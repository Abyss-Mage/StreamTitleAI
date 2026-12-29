package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"net/mail"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

const sessionLength = 30 * 24 * time.Hour

var errSignIn = fail(401, "Please sign in.")

func (s *server) cookieName(name string) string {
	if s.secure() {
		return "__Host-" + name // the browser then refuses it from subdomains and without HTTPS
	}
	return name
}

func (s *server) setCookie(w http.ResponseWriter, name, value string, age time.Duration) {
	http.SetCookie(w, &http.Cookie{
		Name: s.cookieName(name), Value: value, Path: "/", MaxAge: int(age.Seconds()),
		HttpOnly: true, Secure: s.secure(), SameSite: http.SameSiteLaxMode,
	})
}

func (s *server) startSession(ctx context.Context, w http.ResponseWriter, uid string) error {
	token, hash := randomToken()
	_, err := s.db.Exec(ctx, `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`, hash, uid, time.Now().Add(sessionLength))
	if err != nil {
		return err
	}
	s.setCookie(w, "session", token, sessionLength)
	return nil
}

func (s *server) currentUser(r *http.Request) (user, error) {
	var u user
	cookie, err := r.Cookie(s.cookieName("session"))
	if err != nil {
		return u, errSignIn
	}
	err = s.db.QueryRow(r.Context(), `
		SELECT users.id, email FROM sessions JOIN users ON users.id = user_id
		WHERE token_hash = $1 AND expires_at > now()`, hashToken(cookie.Value)).Scan(&u.ID, &u.Email)
	if errors.Is(err, pgx.ErrNoRows) {
		return u, errSignIn
	}
	return u, err
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Token    string `json:"token"`
}

func cleanEmail(text string) (string, error) {
	text = strings.ToLower(strings.TrimSpace(text))
	address, err := mail.ParseAddress(text)
	if err != nil || address.Address != text || len(text) > 254 || strings.ContainsAny(text, "\r\n\"") {
		return "", fail(400, "Please enter a valid email address.")
	}
	return text, nil
}

func checkNewPassword(password string) error {
	if utf8.RuneCountInString(password) < 8 || len(password) > 200 {
		return fail(400, "Please choose a password of 8 to 200 characters.")
	}
	return nil
}

// mailLink stores a new one-time link and sends it. Older links for the same purpose stop working.
func (s *server) mailLink(ctx context.Context, uid, email, purpose string) error {
	token, hash := randomToken()
	m := message{to: email, subject: "Confirm your StreamTitle.AI account",
		text: "Welcome to StreamTitle.AI!\n\nOpen this link within 24 hours to confirm your email address:\n"}
	age := 24 * time.Hour
	if purpose == "reset" {
		m.subject = "Reset your StreamTitle.AI password"
		m.text = "Open this link within one hour to choose a new password:\n"
		age = time.Hour
	}
	// After the #, so the secret never appears in server logs or in the Referer header.
	m.text += s.cfg.clientURL + "/login#" + purpose + "=" + token + "\n\nIf you did not ask for this, you can ignore this mail.\n"
	_, err := s.db.Exec(ctx, `WITH old AS (DELETE FROM email_tokens WHERE user_id = $2 AND purpose = $3)
		INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES ($1, $2, $3, $4)`, hash, uid, purpose, time.Now().Add(age))
	if err == nil {
		s.sendLater(m)
	}
	return err
}

// useLink returns the user of a mailed link and makes the link unusable.
func useLink(ctx context.Context, tx pgx.Tx, token, purpose string) (uid string, err error) {
	err = tx.QueryRow(ctx, `DELETE FROM email_tokens WHERE token_hash = $1 AND purpose = $2 AND expires_at > now() RETURNING user_id`,
		hashToken(token), purpose).Scan(&uid)
	if errors.Is(err, pgx.ErrNoRows) {
		err = fail(400, "This link is invalid or has expired. Please ask for a new one.")
	}
	return uid, err
}

// The answer is always the same, so nobody can find out who has an account here.
func (s *server) register(w http.ResponseWriter, r *http.Request) error {
	var in credentials
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	email, err := cleanEmail(in.Email)
	if err != nil {
		return err
	}
	if err := checkNewPassword(in.Password); err != nil {
		return err
	}
	if err := s.mailLimit.check(w, email); err != nil {
		return err
	}
	// Signing up again before confirming replaces the first password.
	var uid string
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO users (email, password_hash) VALUES ($1, $2)
		ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash WHERE NOT users.email_verified
		RETURNING id`, email, s.hashPassword(in.Password)).Scan(&uid)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		s.sendLater(message{to: email, subject: "You already have a StreamTitle.AI account",
			text: "Someone, probably you, tried to sign up with this address. You already have an account:\n" +
				s.cfg.clientURL + "/login\n\nIf you forgot your password, choose \"Forgot password?\" there.\n"})
	case err != nil:
		return err
	default:
		if err := s.mailLink(r.Context(), uid, email, "verify"); err != nil {
			return err
		}
	}
	return writeJSON(w, 200, success)
}

func (s *server) login(w http.ResponseWriter, r *http.Request) error {
	var in credentials
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	wrong := fail(401, "Wrong email or password.")
	email, err := cleanEmail(in.Email)
	if err != nil || len(in.Password) > 200 {
		return wrong
	}
	// Also per account, against guessing from many addresses
	if err := s.loginLimit.check(w, email); err != nil {
		return err
	}
	var uid, hash string
	var verified bool
	err = s.db.QueryRow(r.Context(), `SELECT id, coalesce(password_hash, ''), email_verified FROM users WHERE email = $1`, email).Scan(&uid, &hash, &verified)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	ok, err := s.checkPassword(hash, in.Password)
	if err != nil {
		return err
	}
	if !ok {
		return wrong
	}
	if !verified {
		if s.mailLimit.check(w, email) == nil {
			if err := s.mailLink(r.Context(), uid, email, "verify"); err != nil {
				return err
			}
		}
		return &httpError{403, "Please confirm your email address first. We have sent you a new link.", "unverified"}
	}
	if err := s.startSession(r.Context(), w, uid); err != nil {
		return err
	}
	return writeJSON(w, 200, user{uid, email})
}

// Confirming does not sign in: whoever opens the link must also know the password.
func (s *server) verifyEmail(w http.ResponseWriter, r *http.Request) error {
	var in credentials
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		uid, err := useLink(r.Context(), tx, in.Token, "verify")
		if err != nil {
			return err
		}
		_, err = tx.Exec(r.Context(), `UPDATE users SET email_verified = true WHERE id = $1`, uid)
		return err
	})
	if err != nil {
		return err
	}
	return writeJSON(w, 200, success)
}

func (s *server) forgotPassword(w http.ResponseWriter, r *http.Request) error {
	var in credentials
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	email, err := cleanEmail(in.Email)
	if err != nil {
		return err
	}
	if err := s.mailLimit.check(w, email); err != nil {
		return err
	}
	var uid string
	err = s.db.QueryRow(r.Context(), `SELECT id FROM users WHERE email = $1`, email).Scan(&uid)
	if err == nil {
		err = s.mailLink(r.Context(), uid, email, "reset")
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	return writeJSON(w, 200, success)
}

func (s *server) resetPassword(w http.ResponseWriter, r *http.Request) error {
	var in credentials
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	if err := checkNewPassword(in.Password); err != nil {
		return err
	}
	hash := s.hashPassword(in.Password)
	err := pgx.BeginFunc(r.Context(), s.db, func(tx pgx.Tx) error {
		uid, err := useLink(r.Context(), tx, in.Token, "reset")
		if err != nil {
			return err
		}
		// The link proves the address too. Whoever was signed in with the old password is signed out.
		if _, err := tx.Exec(r.Context(), `UPDATE users SET password_hash = $2, email_verified = true WHERE id = $1`, uid, hash); err != nil {
			return err
		}
		_, err = tx.Exec(r.Context(), `DELETE FROM sessions WHERE user_id = $1`, uid)
		return err
	})
	if err != nil {
		return err
	}
	return writeJSON(w, 200, success)
}

func (s *server) logout(w http.ResponseWriter, r *http.Request) error {
	if cookie, err := r.Cookie(s.cookieName("session")); err == nil {
		if _, err := s.db.Exec(r.Context(), `DELETE FROM sessions WHERE token_hash = $1`, hashToken(cookie.Value)); err != nil {
			return err
		}
	}
	s.setCookie(w, "session", "", -time.Second)
	return writeJSON(w, 200, success)
}

func (s *server) logoutAll(w http.ResponseWriter, r *http.Request, u user) error {
	if _, err := s.db.Exec(r.Context(), `DELETE FROM sessions WHERE user_id = $1`, u.ID); err != nil {
		return err
	}
	s.setCookie(w, "session", "", -time.Second)
	return writeJSON(w, 200, success)
}

// --- Sign in with Google ---

func (s *server) googleRedirect() string { return s.cfg.clientURL + "/api/v1/auth/google/callback" }

// One secret in a cookie protects the round trip: Google gets two different hashes of it, as state and as PKCE challenge.
func googleProof(secret string) (state, challenge string) {
	stateSum := sha256.Sum256([]byte("state:" + secret))
	challengeSum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(stateSum[:]), base64.RawURLEncoding.EncodeToString(challengeSum[:])
}

func (s *server) googleStart(w http.ResponseWriter, r *http.Request) error {
	if s.cfg.googleID == "" || s.cfg.googleSecret == "" {
		http.Redirect(w, r, "/login#error=google_off", http.StatusSeeOther)
		return nil
	}
	secret, _ := randomToken()
	state, challenge := googleProof(secret)
	s.setCookie(w, "google", secret, 10*time.Minute)
	http.Redirect(w, r, "https://accounts.google.com/o/oauth2/v2/auth?"+url.Values{
		"client_id": {s.cfg.googleID}, "redirect_uri": {s.googleRedirect()}, "response_type": {"code"},
		"scope": {"openid email"}, "prompt": {"select_account"},
		"state": {state}, "code_challenge": {challenge}, "code_challenge_method": {"S256"},
	}.Encode(), http.StatusSeeOther)
	return nil
}

func (s *server) googleCallback(w http.ResponseWriter, r *http.Request) error {
	uid, err := s.googleUser(r)
	s.setCookie(w, "google", "", -time.Second)
	if err == nil {
		err = s.startSession(r.Context(), w, uid)
	}
	if err != nil {
		log.Println("Google sign-in failed:", err)
		http.Redirect(w, r, "/login#error=google", http.StatusSeeOther)
		return nil
	}
	http.Redirect(w, r, "/home", http.StatusSeeOther)
	return nil
}

func (s *server) googleUser(r *http.Request) (uid string, err error) {
	cookie, err := r.Cookie(s.cookieName("google"))
	if err != nil {
		return "", errors.New("no sign-in was started in this browser")
	}
	if state, _ := googleProof(cookie.Value); r.FormValue("state") != state || r.FormValue("code") == "" {
		return "", errors.New("wrong state or no code: " + r.FormValue("error"))
	}
	tokens, err := s.googleTokens(r.Context(), url.Values{
		"grant_type": {"authorization_code"}, "code": {r.FormValue("code")},
		"redirect_uri": {s.googleRedirect()}, "code_verifier": {cookie.Value},
	})
	if err != nil {
		return "", err
	}
	var info struct {
		Sub      string `json:"sub"`
		Email    string `json:"email"`
		Verified bool   `json:"email_verified"`
	}
	if err := s.getJSON(r.Context(), 10*time.Second, "https://openidconnect.googleapis.com/v1/userinfo", nil, bearer(tokens.AccessToken), &info); err != nil {
		return "", err
	}
	email, err := cleanEmail(info.Email)
	if err != nil || !info.Verified || info.Sub == "" {
		return "", errors.New("Google did not confirm the email address")
	}

	err = s.db.QueryRow(r.Context(), `SELECT id FROM users WHERE google_sub = $1`, info.Sub).Scan(&uid)
	if !errors.Is(err, pgx.ErrNoRows) {
		return uid, err
	}
	// An unconfirmed account with this address may have been made by someone else, so its password is removed.
	err = s.db.QueryRow(r.Context(), `
		INSERT INTO users (email, google_sub, email_verified) VALUES ($1, $2, true)
		ON CONFLICT (email) DO UPDATE SET google_sub = excluded.google_sub, email_verified = true,
			password_hash = CASE WHEN users.email_verified THEN users.password_hash END
		WHERE users.google_sub IS NULL
		RETURNING id`, email, info.Sub).Scan(&uid)
	return uid, err
}
