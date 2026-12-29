package main

import (
	"net/http"
	"net/url"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

const goodPassword = "correct horse"

// mailed returns the secret from the newest mail with a link for this purpose.
func (a *app) mailed(purpose string) string {
	a.t.Helper()
	a.s.mails.Wait()
	a.mu.Lock()
	defer a.mu.Unlock()
	link := regexp.MustCompile(`http://localhost:3001/login#` + purpose + `=(\w+)`)
	for _, m := range slices.Backward(a.mails) {
		if found := link.FindStringSubmatch(m.text); found != nil {
			return found[1]
		}
	}
	a.t.Fatal("no mail with a link for ", purpose)
	return ""
}

func newEmail() string {
	token, _ := randomToken()
	return strings.ToLower(token[:12]) + "@example.com"
}

func TestSignUpConfirmAndSignIn(t *testing.T) {
	a := newApp(t)
	in := object{"email": newEmail(), "password": goodPassword}
	upper := object{"email": strings.ToUpper(in["email"].(string)), "password": goodPassword}

	equal(t, a.api("POST", "/auth/register", "", in).status, 200)
	equal(t, a.api("POST", "/auth/login", "", object{"email": in["email"], "password": "wrong password"}).status, 401)
	early := a.api("POST", "/auth/login", "", in)
	equal(t, []any{early.status, early.data["code"], early.session()}, []any{403, "unverified", ""})

	link := a.mailed("verify")
	equal(t, a.api("POST", "/auth/reset", "", object{"token": link, "password": goodPassword}).status, 400, "a confirm link resets nothing")
	equal(t, a.api("POST", "/auth/verify", "", object{"token": link}).status, 200)
	equal(t, a.api("POST", "/auth/verify", "", object{"token": link}).status, 400, "used twice")

	login := a.api("POST", "/auth/login", "", upper)
	equal(t, login.status, 200)
	equal(t, a.api("GET", "/auth/me", login.session(), nil).data["email"], in["email"])
	cookie := login.cookies[0]
	equal(t, []any{cookie.HttpOnly, cookie.SameSite}, []any{true, http.SameSiteLaxMode})
	if strings.Contains(a.value(`SELECT string_agg(password_hash, '') FROM users WHERE email = $1`, in["email"]), goodPassword) {
		t.Error("password stored as text")
	}

	// Someone else signing up with the address changes nothing and learns nothing.
	again := a.api("POST", "/auth/register", "", object{"email": in["email"], "password": "attacker's own"})
	equal(t, []any{again.status, again.text}, []any{200, "{\"success\":true}\n"})
	equal(t, a.api("POST", "/auth/login", "", in).status, 200)

	equal(t, a.api("POST", "/auth/logout", login.session(), nil).status, 200)
	equal(t, a.api("GET", "/auth/me", login.session(), nil).status, 401)
}

func TestBadSignUps(t *testing.T) {
	a := newApp(t)
	for _, in := range []object{{}, {"email": "x", "password": goodPassword}, {"email": "a@b.c\r\nBcc: d@e.f", "password": goodPassword},
		{"email": "Name <a@b.c>", "password": goodPassword}, {"email": newEmail(), "password": "short"}, {"email": 5}} {
		equal(t, a.api("POST", "/auth/register", "", in).status, 400, in)
	}
	broken := a.api("POST", "/auth/login", "", "{")
	equal(t, broken.status, 400)
	if broken.data["error"] == nil {
		t.Error("no explanation for broken JSON")
	}
	equal(t, a.api("POST", "/auth/register", "", `{"email":"`+strings.Repeat("x", 200<<10)+`"}`).status, 413)
}

func TestResetPassword(t *testing.T) {
	a := newApp(t)
	m := a.member()
	equal(t, a.api("POST", "/auth/forgot", "", object{"email": newEmail()}).status, 200, "unknown address")
	equal(t, a.api("POST", "/auth/forgot", "", object{"email": m.email}).status, 200)
	first := a.mailed("reset")
	a.api("POST", "/auth/forgot", "", object{"email": m.email})
	second := a.mailed("reset")
	equal(t, a.api("POST", "/auth/reset", "", object{"token": first, "password": goodPassword}).status, 400, "older link")
	a.exec(`UPDATE email_tokens SET expires_at = now() WHERE user_id = $1`, m.id)
	equal(t, a.api("POST", "/auth/reset", "", object{"token": second, "password": goodPassword}).status, 400, "expired link")

	a.api("POST", "/auth/forgot", "", object{"email": m.email})
	third := a.mailed("reset")
	equal(t, a.api("POST", "/auth/reset", "", object{"token": third, "password": "short"}).status, 400)
	equal(t, a.api("POST", "/auth/reset", "", object{"token": third, "password": goodPassword}).status, 200)
	equal(t, a.api("GET", "/auth/me", m.session, nil).status, 401, "old sessions end")
	equal(t, a.api("POST", "/auth/login", "", object{"email": m.email, "password": goodPassword}).status, 200)
}

func TestGuessingAndMailingAreLimited(t *testing.T) {
	a := newApp(t)
	m := a.member()
	for range 10 {
		equal(t, a.api("POST", "/auth/login", "", object{"email": m.email, "password": "guess"}).status, 401)
	}
	equal(t, a.api("POST", "/auth/login", "", object{"email": m.email, "password": "guess"}).status, 429)
	for range 5 {
		a.api("POST", "/auth/forgot", "", object{"email": m.email})
	}
	equal(t, a.api("POST", "/auth/forgot", "", object{"email": m.email}).status, 429)
	a.s.mails.Wait()
	equal(t, len(a.mails), 5)
}

func TestSessions(t *testing.T) {
	a := newApp(t)
	m := a.member()
	equal(t, a.api("GET", "/profile", "", nil).status, 401)
	equal(t, a.api("GET", "/profile", "made-up", nil).status, 401)
	equal(t, a.api("GET", "/profile", m.session, nil).status, 200)
	equal(t, a.value(`SELECT count(*) FROM sessions WHERE token_hash = convert_to($1, 'UTF8')`, m.session), "0", "stored readable")
	a.exec(`UPDATE sessions SET expires_at = now() WHERE user_id = $1`, m.id)
	equal(t, a.api("GET", "/profile", m.session, nil).status, 401)

	m = a.member()
	other := a.api("POST", "/auth/logout-all", m.session, nil)
	equal(t, other.status, 200)
	equal(t, a.api("GET", "/auth/me", m.session, nil).status, 401)
}

func TestGoogleSignIn(t *testing.T) {
	a := newApp(t)
	email, verified := newEmail(), true
	a.fake("oauth2.googleapis.com/token", func(_ *http.Request, body string) (int, any) {
		f := form(body)
		equal(t, []string{f.Get("client_secret"), f.Get("redirect_uri")}, []string{"g-secret", "http://localhost:3001/api/v1/auth/google/callback"})
		_, challenge := googleProof(f.Get("code_verifier"))
		equal(t, challenge, f.Get("code"), "the test uses the challenge as code")
		return 200, object{"access_token": "ga"}
	})
	a.fake("openidconnect.googleapis.com/", func(r *http.Request, _ string) (int, any) {
		return 200, object{"sub": "sub-" + email, "email": email, "email_verified": verified}
	})
	// signIn returns the session, or "" if it was refused
	signIn := func(change func(state, cookie *string)) string {
		start := a.api("GET", "/auth/google", "", nil)
		address, _ := url.Parse(start.headers.Get("Location"))
		equal(t, address.Host, "accounts.google.com")
		state, cookie := address.Query().Get("state"), start.cookies[0].Value
		if strings.Contains(address.String(), cookie) {
			t.Error("the cookie's secret is in the address")
		}
		if change != nil {
			change(&state, &cookie)
		}
		back := a.send("GET", "/api/v1/auth/google/callback?"+url.Values{"state": {state}, "code": {address.Query().Get("code_challenge")}}.Encode(),
			"", nil, headers{"Cookie": "google=" + cookie})
		if back.headers.Get("Location") != "/home" {
			equal(t, back.headers.Get("Location"), "/login#error=google")
			return ""
		}
		return back.session()
	}
	equal(t, signIn(func(state, _ *string) { *state = "other" }), "")
	equal(t, signIn(func(_, cookie *string) { *cookie = "other" }), "")
	verified = false
	equal(t, signIn(nil), "")
	verified = true

	first := a.api("GET", "/auth/me", signIn(nil), nil)
	equal(t, first.data["email"], email)
	equal(t, a.api("GET", "/auth/me", signIn(nil), nil).data["uid"], first.data["uid"], "same account next time")

	// Someone prepared an unconfirmed account with a password of their own: Google's owner gets it, the password stops working.
	email = newEmail()
	a.api("POST", "/auth/register", "", object{"email": email, "password": goodPassword})
	if signIn(nil) == "" {
		t.Error("not signed in")
	}
	equal(t, a.api("POST", "/auth/login", "", object{"email": email, "password": goodPassword}).status, 401)
}

func TestOtherWebsitesAreRefused(t *testing.T) {
	a := newApp(t)
	m := a.member()
	for _, h := range []headers{{"Sec-Fetch-Site": "cross-site"}, {"Sec-Fetch-Site": "same-site"}, {"Origin": "https://evil.example"}} {
		equal(t, a.send("DELETE", "/api/v1/history", m.session, nil, h).status, 403, h)
	}
	equal(t, a.send("DELETE", "/api/v1/history", m.session, nil, headers{"Origin": "http://localhost:3001"}).status, 200)
	equal(t, a.api("GET", "/profile", m.session, nil).headers.Get("Access-Control-Allow-Origin"), "")
}

func TestSecureCookiesOnHTTPS(t *testing.T) {
	a := newApp(t, func(c *config) { c.clientURL = "https://app.example" })
	m := a.member()
	logout := a.api("POST", "/auth/logout", m.session, nil)
	equal(t, []any{logout.cookies[0].Name, logout.cookies[0].Secure}, []any{"__Host-session", true})
	if logout.headers.Get("Strict-Transport-Security") == "" {
		t.Error("no HSTS")
	}
}

func TestVisitorAddress(t *testing.T) {
	a := newApp(t, func(c *config) { c.trustProxy = true })
	r, _ := http.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.0.0.2:99"
	equal(t, a.s.ip(r), "10.0.0.2")
	r.Header.Set("X-Forwarded-For", "1.1.1.1, 2.2.2.2")
	equal(t, a.s.ip(r), "2.2.2.2", "the first one can be made up")
	a.s.cfg.trustProxy = false
	equal(t, a.s.ip(r), "10.0.0.2")
}

func TestWebsite(t *testing.T) {
	a := newApp(t)
	page := a.send("GET", "/home", "", nil, nil)
	equal(t, page.status, 200)
	policy := page.headers.Get("Content-Security-Policy")
	// printf 'boot()' | openssl dgst -sha256 -binary | base64
	want, _ := exec.Command("sh", "-c", "printf 'boot()' | openssl dgst -sha256 -binary | base64").Output()
	if len(want) > 0 && !strings.Contains(policy, "script-src 'self' 'sha256-"+strings.TrimSpace(string(want))+"';") {
		t.Error("policy:", policy)
	}
	equal(t, a.send("GET", "/payment/success", "", nil, nil).text, "paid")
	equal(t, a.send("GET", "/", "", nil, nil).headers.Get("Location"), "/home")
	missing := a.send("GET", "/nope", "", nil, nil)
	equal(t, []any{missing.status, missing.text}, []any{404, "nothing here"})
	equal(t, a.send("GET", "/%2e%2e/%2e%2e/etc/passwd", "", nil, nil).status, 404)
	if !strings.Contains(a.send("GET", "/_next/static/a.js", "", nil, nil).headers.Get("Cache-Control"), "immutable") {
		t.Error("static files are not cached")
	}
	equal(t, a.api("GET", "/nope", "", nil).data["error"], "Not found.")
	equal(t, a.send("GET", "/healthz", "", nil, nil).status, 200)
}

func TestConfig(t *testing.T) {
	set := func(key string) { t.Setenv("TOKEN_ENCRYPTION_KEY", key) }
	t.Setenv("DATABASE_URL", "postgres://x")
	for key, ok := range map[string]bool{"": false, "short": false, strings.Repeat("a", 64): false, strings.Repeat("ab", 32): true} {
		set(key)
		_, err := loadConfig()
		equal(t, err == nil, ok, key)
	}
	set(strings.Repeat("ab", 32))
	t.Setenv("CLIENT_URL", "https://app.example/")
	c, _ := loadConfig()
	equal(t, c.clientURL, "https://app.example")
	t.Setenv("AI_MODELS", "a/b=B")
	c, _ = loadConfig()
	equal(t, c.models, []aiModel{{"a/b", "B"}})
	t.Setenv("AI_MODELS", "a/b")
	if _, err := loadConfig(); err == nil {
		t.Error("accepted a model without a name")
	}
}

func TestEncryption(t *testing.T) {
	s := newServer(config{encryptionKey: "test-only-encryption-key-0123456789"}, nil)
	sealed := s.encrypt("sécret", "u1/twitch")
	if sealed == s.encrypt("sécret", "u1/twitch") {
		t.Error("same text twice gives the same result")
	}
	plain, err := s.decrypt(sealed, "u1/twitch")
	equal(t, []any{plain, err}, []any{"sécret", nil})
	flipped := []byte(sealed)
	flipped[5] ^= 1
	for _, bad := range [][2]string{{string(flipped), "u1/twitch"}, {sealed, "u2/twitch"}, {"zz", "u1/twitch"}, {"", "u1/twitch"}} {
		if _, err := s.decrypt(bad[0], bad[1]); err == nil {
			t.Error("opened", bad)
		}
	}
}

func TestProfiles(t *testing.T) {
	a := newApp(t)
	owner, other := a.member(), a.member()
	created := atOnce(3, func(int) reply { return a.api("POST", "/profile", owner.session, object{"name": "P"}) })
	equal(t, []int{count(created, 200), count(created, 402)}, []int{1, 2})
	id := a.value(`SELECT id FROM profiles WHERE user_id = $1`, owner.id)

	equal(t, a.api("GET", "/profile", other.session, nil).text, "[]\n")
	equal(t, a.api("PUT", "/profile/"+id, other.session, object{"name": "Stolen"}).status, 404)
	a.api("DELETE", "/profile/"+id, other.session, nil)
	equal(t, a.value(`SELECT name FROM profiles WHERE id = $1`, id), "P")

	a.makePro(owner)
	equal(t, a.api("POST", "/profile", owner.session, object{"name": "Second"}).status, 200)
	equal(t, a.api("DELETE", "/profile/"+id, owner.session, nil).status, 200)
	equal(t, a.value(`SELECT count(*) FROM profiles WHERE user_id = $1`, owner.id), "1")
}

func TestProfileFields(t *testing.T) {
	a := newApp(t)
	m := a.member()
	id := a.api("POST", "/profile", m.session, object{"name": "Main", "isPro": true}).data["id"].(string)
	saved := a.api("PUT", "/profile/"+id, m.session, object{"id": "x", "tone": "Funny", "bannedWords": list{"a", " ", "b "}, "extra": 1})
	want := object{"id": id, "name": "Main", "tone": "Funny", "voiceGuidelines": "", "bannedWords": list{"a", "b"}, "defaultCTAs": list{}, "logoUrl": ""}
	equal(t, saved.data, want)
	for _, body := range []object{{"name": ""}, {"name": 5}, {"bannedWords": "x"}, {"bannedWords": list{object{}}}, {"tone": strings.Repeat("x", 501)},
		{"tone": "a\x00b"}, {"logoUrl": "javascript:alert(1)"}} {
		equal(t, a.api("PUT", "/profile/"+id, m.session, body).status, 400, body)
	}
	equal(t, a.api("PUT", "/profile/a%2Fb%2Fc", m.session, object{"name": "x"}).status, 404)
}

// --- Connected accounts ---

func (a *app) startConnect(m member, provider string) *url.URL {
	a.t.Helper()
	address, _ := a.api("POST", "/auth/connect/"+provider+"/start", m.session, nil).data["url"].(string)
	found, _ := url.Parse(address)
	return found
}

func TestConnectionBelongsToWhoStartedIt(t *testing.T) {
	a := newApp(t)
	m, attacker := a.member(), a.member()
	address := a.startConnect(attacker, "twitch")
	equal(t, address.Host, "id.twitch.tv")
	equal(t, address.Query().Get("redirect_uri"), "http://localhost:3001/settings")
	own := a.startConnect(m, "youtube").Query().Get("state")
	for _, state := range []string{address.Query().Get("state"), "twitch_connect", "", own, strings.Replace(own, "youtube", "twitch", 1),
		a.s.createState("twitch", m.id, time.Now().Add(-time.Second))} {
		equal(t, a.api("POST", "/auth/connect/twitch", m.session, object{"code": "c", "state": state}).status, 400, state)
	}
	equal(t, a.value(`SELECT count(*) FROM connections WHERE user_id = $1`, m.id), "0")
	equal(t, a.api("POST", "/auth/connect/constructor/start", m.session, nil).status, 404)
}

func TestTwitch(t *testing.T) {
	a := newApp(t)
	m := a.member()
	valid, revoked := "access-1", ""
	a.fake("id.twitch.tv/oauth2/revoke", func(_ *http.Request, body string) (int, any) { revoked = form(body).Get("token"); return 200, "{}" })
	a.fake("id.twitch.tv/oauth2/token", func(_ *http.Request, body string) (int, any) {
		equal(t, form(body).Get("client_secret"), "tw-secret")
		if form(body).Get("grant_type") == "refresh_token" {
			equal(t, form(body).Get("refresh_token"), "refresh-1")
			valid = "access-2"
			return 200, object{"access_token": "access-2", "refresh_token": "refresh-2"}
		}
		return 200, object{"access_token": "access-1", "refresh_token": "refresh-1"}
	})
	a.fake("api.twitch.tv/helix/", func(r *http.Request, _ string) (int, any) {
		if r.Header.Get("Authorization") != "Bearer "+valid || r.Header.Get("Client-Id") != "tw-id" {
			return 401, "{}"
		}
		switch {
		case strings.HasSuffix(r.URL.Path, "/users"):
			return 200, object{"data": list{object{"id": "7", "display_name": "Streamer", "profile_image_url": "p"}}}
		case strings.HasSuffix(r.URL.Path, "/followers"):
			return 200, object{"total": 12}
		}
		return 200, object{"data": list{}}
	})
	state := a.startConnect(m, "twitch").Query().Get("state")
	equal(t, a.api("POST", "/auth/connect/twitch", m.session, object{"code": "c", "state": state}).data["channelName"], "Streamer")
	stored := func() connection {
		c := connection{uid: m.id, provider: "twitch"}
		c.AccessToken = a.value(`SELECT access_token FROM connections WHERE user_id = $1`, m.id)
		c.RefreshToken = a.value(`SELECT refresh_token FROM connections WHERE user_id = $1`, m.id)
		if strings.Contains(c.AccessToken+c.RefreshToken, "-1") {
			t.Error("tokens stored readable")
		}
		if err := a.s.openTokens(&c, "Twitch"); err != nil {
			t.Fatal(err)
		}
		return c
	}
	equal(t, stored().RefreshToken, "refresh-1")

	valid = "none" // four hours later
	equal(t, a.api("GET", "/twitch/analytics", m.session, nil).get("stats", "followers"), 12)
	equal(t, stored().RefreshToken, "refresh-2")
	equal(t, a.api("GET", "/youtube/connections", m.session, nil).get("twitch", "channelName"), "Streamer")

	equal(t, a.api("GET", "/twitch/analytics", a.member().session, nil).status, 404)
	equal(t, a.api("DELETE", "/auth/connect/twitch", m.session, nil).status, 200)
	equal(t, revoked, "access-2")
	equal(t, a.api("GET", "/youtube/connections", m.session, nil).get("twitch", "connected"), false)
}

func TestTwitchPermissionWithdrawn(t *testing.T) {
	a := newApp(t)
	m := a.member()
	refuse := func(status int) func(*http.Request, string) (int, any) {
		return func(*http.Request, string) (int, any) { return status, "{}" }
	}
	a.fake("api.twitch.tv/", refuse(401))
	a.fake("id.twitch.tv/", refuse(400))
	c := connection{uid: m.id, provider: "twitch", channelID: "7", channelName: "S", oauthTokens: oauthTokens{"a", "r"}}
	if err := a.s.saveConnection(t.Context(), c); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		answer := a.api("GET", "/twitch/analytics", m.session, nil)
		equal(t, []any{answer.status, answer.data["code"]}, []any{409, "reconnect"})
		a.exec(`UPDATE connections SET access_token = 'zz' WHERE user_id = $1`, m.id) // unreadable, for the second round
	}
	// Disconnecting works even when Twitch refuses
	equal(t, a.api("DELETE", "/auth/connect/twitch", m.session, nil).status, 200)
	equal(t, a.value(`SELECT count(*) FROM connections WHERE user_id = $1`, m.id), "0")
}

func TestYouTube(t *testing.T) {
	a := newApp(t)
	m := a.member()
	query := a.startConnect(m, "youtube").Query()
	equal(t, []string{query.Get("access_type"), query.Get("redirect_uri")}, []string{"offline", "http://localhost:3001/settings"})
	for scope := range strings.FieldsSeq(query.Get("scope")) {
		if !strings.HasSuffix(scope, ".readonly") {
			t.Error("asks for more than reading:", scope)
		}
	}

	channels, revoked, withdrawn := list{}, "", false
	a.fake("oauth2.googleapis.com/token", func(*http.Request, string) (int, any) {
		if withdrawn {
			return 400, object{"error": "invalid_grant"}
		}
		return 200, object{"access_token": "ya", "refresh_token": "yr"}
	})
	a.fake("oauth2.googleapis.com/revoke", func(_ *http.Request, body string) (int, any) { revoked = form(body).Get("token"); return 200, "{}" })
	a.fake("www.googleapis.com/youtube/v3/channels", func(*http.Request, string) (int, any) { return 200, object{"items": channels} })
	a.fake("www.googleapis.com/youtube/v3/playlistItems", func(*http.Request, string) (int, any) { return 404, "{}" })
	a.fake("youtubeanalytics.googleapis.com/", func(*http.Request, string) (int, any) { return 200, "{}" }) // a new channel has no rows
	finish := func() reply {
		return a.api("POST", "/auth/connect/youtube", m.session, object{"code": "c", "state": query.Get("state")})
	}
	equal(t, finish().status, 400, "no channel")
	channels = list{object{"id": "UC1", "snippet": object{"title": "My channel"}, "statistics": object{"subscriberCount": "250"}}}
	equal(t, finish().data["channelName"], "My channel")

	equal(t, a.api("GET", "/youtube/analytics/growth", m.session, nil).data["growthData"], list{})
	stats := a.api("GET", "/youtube/analytics", m.session, nil)
	equal(t, []any{stats.get("stats", "totalSubscribers"), stats.get("stats", "watchHours12Months"), stats.get("stats", "netSubs")}, []any{250, 0, 0})
	equal(t, a.api("GET", "/youtube/videos", m.session, nil).data["videos"], list{}, "no uploads yet")

	a.fake("youtubeanalytics.googleapis.com/", func(r *http.Request, _ string) (int, any) {
		if r.FormValue("dimensions") == "day" {
			return 200, object{"rows": list{list{"2026-12-05", 7, 3}}}
		}
		return 200, object{"rows": list{list{120, 7, 3, 90, 41.6, 5, 2}}}
	})
	a.fake("www.googleapis.com/youtube/v3/playlistItems", func(*http.Request, string) (int, any) {
		return 200, object{"items": list{object{"contentDetails": object{"videoId": "v1"}}, object{"contentDetails": object{"videoId": "v2"}}}}
	})
	a.fake("www.googleapis.com/youtube/v3/videos", func(r *http.Request, _ string) (int, any) {
		equal(t, r.FormValue("id"), "v1,v2")
		return 200, object{"items": list{object{"id": "v1", "snippet": object{"title": "T"}}}}
	})
	equal(t, a.api("GET", "/youtube/analytics/growth", m.session, nil).data["growthData"], list{object{"day": "12-05", "Gained": 7, "Lost": 3, "Net": 4}})
	stats = a.api("GET", "/youtube/analytics", m.session, nil)
	equal(t, []any{stats.get("stats", "views"), stats.get("stats", "netSubs"), stats.get("stats", "watchTimeHours"), stats.get("stats", "avgViewDuration")}, []any{120, 4, 2, 42})
	equal(t, a.api("GET", "/youtube/videos", m.session, nil).data["videos"], list{object{"id": "v1", "snippet": object{"title": "T"}}})

	withdrawn = true
	equal(t, a.api("GET", "/youtube/videos", m.session, nil).data["code"], "reconnect")
	equal(t, a.api("GET", "/youtube/videos", a.member().session, nil).data["code"], "not_connected")
	a.api("DELETE", "/auth/connect/youtube", m.session, nil)
	equal(t, revoked, "yr")
}

func TestFeedback(t *testing.T) {
	a := newApp(t)
	m := a.member()
	send := func(kind, text string) int {
		return a.api("POST", "/feedback", m.session, object{"type": kind, "message": text}).status
	}
	equal(t, send("General", "<img src=x> é"), 200)
	raw := string(a.mails[0].bytes("owner@example.com"))
	equal(t, []string{a.mails[0].to, a.mails[0].replyTo}, []string{"owner@example.com", m.email})
	if strings.Contains(raw, "text/html") || !strings.Contains(raw, "Content-Type: text/plain") {
		t.Error("not plain text:", raw)
	}
	equal(t, send("Hi\r\nBcc: x@example.com", "x"), 400)
	equal(t, send("General", " "), 400)
	equal(t, send("General", strings.Repeat("x", 5001)), 400)
	equal(t, send("General", "x"), 200)
	equal(t, send("General", "x"), 429)
}
