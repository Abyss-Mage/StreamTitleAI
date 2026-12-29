package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"golang.org/x/crypto/argon2"
)

// A separate key for every purpose, all derived from TOKEN_ENCRYPTION_KEY.
func (s *server) key(purpose string) []byte {
	mac := hmac.New(sha256.New, []byte(s.cfg.encryptionKey))
	mac.Write([]byte(purpose))
	return mac.Sum(nil)
}

func (s *server) cipher() cipher.AEAD {
	block, err := aes.NewCipher(s.key("connection-tokens"))
	if err != nil {
		panic(err) // only for a wrong key length
	}
	gcm, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		panic(err)
	}
	return gcm
}

// owner ties the text to one user and platform, so a row copied to another user cannot be opened.
func (s *server) encrypt(text, owner string) string {
	return base64.StdEncoding.EncodeToString(s.cipher().Seal(nil, nil, []byte(text), []byte(owner)))
}

func (s *server) decrypt(text, owner string) (string, error) {
	sealed, err := base64.StdEncoding.DecodeString(text)
	if err != nil {
		return "", err
	}
	plain, err := s.cipher().Open(nil, nil, sealed, []byte(owner))
	return string(plain), err
}

// The state of a "connect account" round trip names the user who started it, so nobody can be tricked into
// linking someone else's channel. Format: <provider>:<expiry>.<signature>
func (s *server) createState(provider, uid string, expires time.Time) string {
	return fmt.Sprintf("%s:%d.%s", provider, expires.Unix(), s.signState(provider, uid, expires.Unix()))
}

func (s *server) signState(provider, uid string, expires int64) string {
	mac := hmac.New(sha256.New, s.key("oauth-state"))
	fmt.Fprintf(mac, "%s|%s|%d", provider, uid, expires)
	return hex.EncodeToString(mac.Sum(nil))
}

func (s *server) checkState(state, provider, uid string) error {
	var expires int64
	_, signed, _ := strings.Cut(state, ":")
	if _, err := fmt.Sscanf(signed, "%d.", &expires); err == nil && time.Now().Unix() < expires &&
		subtle.ConstantTimeCompare([]byte(state), []byte(s.createState(provider, uid, time.Unix(expires, 0)))) == 1 {
		return nil
	}
	return fail(400, "This connection request is invalid or has expired. Please try connecting again.")
}

// randomToken returns a secret for a cookie or link, and the hash that is stored.
func randomToken() (string, []byte) {
	token := rand.Text() + rand.Text()
	return token, hashToken(token)
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// Argon2id with the settings OWASP recommends.
const (
	argonTime   = 2
	argonMemory = 19 * 1024
)

func (s *server) argon(password string, salt []byte) []byte {
	s.hashing <- struct{}{}
	defer func() { <-s.hashing }()
	return argon2.IDKey([]byte(password), salt, argonTime, argonMemory, 1, 32)
}

func (s *server) hashPassword(password string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	encode := base64.RawStdEncoding.EncodeToString
	return fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=1$%s$%s", argonMemory, argonTime, encode(salt), encode(s.argon(password, salt)))
}

// An empty stored hash takes as long as a real one, so the time does not tell whether an account exists.
func (s *server) checkPassword(stored, password string) (bool, error) {
	if stored == "" {
		s.argon(password, make([]byte, 16))
		return false, nil
	}
	parts := strings.Split(stored, "$")
	if len(parts) != 6 || parts[3] != fmt.Sprintf("m=%d,t=%d,p=1", argonMemory, argonTime) {
		return false, errors.New("unknown password hash format")
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, err
	}
	hash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return false, err
	}
	return subtle.ConstantTimeCompare(hash, s.argon(password, salt)) == 1, nil
}
