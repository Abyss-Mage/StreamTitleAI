package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"runtime/debug"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type server struct {
	cfg   config
	db    *pgxpool.Pool
	http  *http.Client
	send  func(message) error
	mails sync.WaitGroup
	daily dailyIdea
	// Password hashing takes 19 MB each, so only a few run at once.
	hashing chan struct{}
	// Per email address: guesses of a password, and mails we send there
	loginLimit, mailLimit *rateLimit
}

func newServer(cfg config, db *pgxpool.Pool) *server {
	s := &server{cfg: cfg, db: db, http: &http.Client{}, hashing: make(chan struct{}, 4),
		loginLimit: newLimit(10, 15*time.Minute), mailLimit: newLimit(5, time.Hour)}
	s.send = s.sendSMTP
	return s
}

// An error whose message is safe to show to the user. Anything else becomes a generic 500.
type httpError struct {
	status  int
	message string
	code    string
}

func (e *httpError) Error() string { return e.message }

func fail(status int, message string) error { return &httpError{status: status, message: message} }

func writeJSON(w http.ResponseWriter, status int, value any) error {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	return json.NewEncoder(w).Encode(value)
}

var success = map[string]bool{"success": true}

func readJSON(w http.ResponseWriter, r *http.Request, into any) error {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 100<<10)).Decode(into)
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return fail(413, "That is too much text.")
	}
	if err != nil {
		return fail(400, "The request could not be read.")
	}
	return nil
}

type user struct {
	ID    string `json:"uid"`
	Email string `json:"email"`
}

type (
	handler     func(w http.ResponseWriter, r *http.Request) error
	userHandler func(w http.ResponseWriter, r *http.Request, u user) error
)

func (h handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	err := h(w, r)
	if err == nil {
		return
	}
	var known *httpError
	if errors.As(err, &known) {
		body := map[string]string{"error": known.message}
		if known.code != "" {
			body["code"] = known.code
		}
		writeJSON(w, known.status, body)
		return
	}
	log.Printf("%s %s failed: %v", r.Method, r.URL.Path, err)
	writeJSON(w, 500, map[string]string{"error": "Something went wrong on our side. Please try again."})
}

// Counts per signed-in user, or per IP address before sign-in.
// shortcut: counters live in this process, move them to the database when running more than one server.
type rateLimit struct {
	max    int
	window time.Duration
	mu     sync.Mutex
	hits   map[string]*rateEntry
}

type rateEntry struct {
	count   int
	resetAt time.Time
}

func newLimit(max int, window time.Duration) *rateLimit {
	return &rateLimit{max: max, window: window, hits: map[string]*rateEntry{}}
}

func (l *rateLimit) check(w http.ResponseWriter, key string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if len(l.hits) > 10000 {
		for k, entry := range l.hits {
			if entry.resetAt.Before(now) {
				delete(l.hits, k)
			}
		}
	}
	entry := l.hits[key]
	if entry == nil || entry.resetAt.Before(now) {
		entry = &rateEntry{resetAt: now.Add(l.window)}
		l.hits[key] = entry
	}
	entry.count++
	if entry.count > l.max {
		w.Header().Set("Retry-After", fmt.Sprint(int(entry.resetAt.Sub(now).Seconds())+1))
		return fail(429, "Too many requests. Please wait a moment and try again.")
	}
	return nil
}

func (s *server) ip(r *http.Request) string {
	if s.cfg.trustProxy {
		// The last address is the one our own proxy added. Earlier ones can be made up by the visitor.
		forwarded := r.Header.Values("X-Forwarded-For")
		if len(forwarded) > 0 {
			parts := strings.Split(forwarded[len(forwarded)-1], ",")
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	return host
}

func (s *server) handler() (http.Handler, error) {
	mux := http.NewServeMux()
	everyone := newLimit(120, time.Minute)
	ai := newLimit(20, time.Minute) // shared by all AI routes, so "unlimited" plans cannot flood the service either

	// Signed-in users only
	private := func(route string, h userHandler, limits ...*rateLimit) {
		mux.Handle(route, handler(func(w http.ResponseWriter, r *http.Request) error {
			u, err := s.currentUser(r)
			if err != nil {
				return err
			}
			for _, limit := range append([]*rateLimit{everyone}, limits...) {
				if err := limit.check(w, u.ID); err != nil {
					return err
				}
			}
			return h(w, r, u)
		}))
	}
	public := func(route string, limit *rateLimit, h handler) {
		mux.Handle(route, handler(func(w http.ResponseWriter, r *http.Request) error {
			if err := limit.check(w, s.ip(r)); err != nil {
				return err
			}
			return h(w, r)
		}))
	}

	account := newLimit(20, time.Minute)
	public("POST /api/v1/auth/register", account, s.register)
	public("POST /api/v1/auth/login", account, s.login)
	public("POST /api/v1/auth/verify", account, s.verifyEmail)
	public("POST /api/v1/auth/forgot", account, s.forgotPassword)
	public("POST /api/v1/auth/reset", account, s.resetPassword)
	public("GET /api/v1/auth/google", account, s.googleStart)
	public("GET /api/v1/auth/google/callback", account, s.googleCallback)
	public("POST /api/v1/auth/logout", newLimit(120, time.Minute), s.logout)
	private("GET /api/v1/auth/me", func(w http.ResponseWriter, r *http.Request, u user) error { return writeJSON(w, 200, u) })
	private("POST /api/v1/auth/logout-all", s.logoutAll)

	connect := newLimit(20, time.Minute)
	private("POST /api/v1/auth/connect/{provider}/start", s.connectStart, connect)
	private("POST /api/v1/auth/connect/{provider}", s.connectFinish, connect)
	private("DELETE /api/v1/auth/connect/{provider}", s.disconnect, connect)

	private("GET /api/v1/profile", s.listProfiles)
	private("POST /api/v1/profile", s.createProfile)
	private("PUT /api/v1/profile/{id}", s.updateProfile)
	private("DELETE /api/v1/profile/{id}", s.deleteProfile)
	private("GET /api/v1/history", s.listHistory)
	private("DELETE /api/v1/history", s.clearHistory)

	private("GET /api/v1/youtube/connections", s.listConnections)
	private("GET /api/v1/youtube/analytics", s.youtubeAnalytics)
	private("GET /api/v1/youtube/analytics/growth", s.youtubeGrowth)
	private("GET /api/v1/youtube/videos", s.youtubeVideos)
	private("GET /api/v1/twitch/analytics", s.twitchAnalytics)

	private("GET /api/v1/ai/models", func(w http.ResponseWriter, r *http.Request, u user) error { return writeJSON(w, 200, s.cfg.models) })
	private("GET /api/v1/ai/daily-idea", s.getDailyIdea, ai)
	private("POST /api/v1/generate", s.metered(s.generate), ai)
	private("POST /api/v1/ai/optimize", s.metered(s.optimize), ai)
	private("POST /api/v1/ai/discover/outliers", s.metered(s.outliers), ai)
	private("POST /api/v1/ai/discover/keywords", s.metered(s.keywords), ai)
	private("POST /api/v1/ai/discover/competitor", s.proOnly(s.competitor), ai)
	private("POST /api/v1/ai/coach", s.proOnly(s.coach), ai)

	private("GET /api/v1/stripe/plan", s.showPlan)
	private("POST /api/v1/stripe/create-checkout-session", s.checkout, newLimit(10, time.Minute))
	private("POST /api/v1/stripe/bypass", s.redeemBeta, newLimit(5, 15*time.Minute))
	mux.Handle("POST /api/v1/stripe/webhook", handler(s.stripeWebhook))
	private("POST /api/v1/feedback", s.feedback, newLimit(5, time.Hour))

	mux.Handle("/api/", handler(func(http.ResponseWriter, *http.Request) error { return fail(404, "Not found.") }))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := s.db.Ping(ctx); err != nil {
			http.Error(w, "database does not answer", 503)
		}
	})
	website, err := s.website()
	if err != nil {
		return nil, err
	}
	mux.Handle("/", website)

	// Refuses changes that another website sends with the visitor's cookie.
	sameSite := http.NewCrossOriginProtection()
	if err := sameSite.AddTrustedOrigin(s.cfg.clientURL); err != nil {
		return nil, err
	}
	sameSite.SetDenyHandler(handler(func(http.ResponseWriter, *http.Request) error {
		return fail(403, "This request came from another website.")
	}))
	return s.guard(sameSite.Handler(mux)), nil
}

func (s *server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'") // web pages set their own
		if s.secure() {
			h.Set("Strict-Transport-Security", "max-age=31536000")
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		defer func() {
			if problem := recover(); problem != nil {
				if problem == http.ErrAbortHandler {
					panic(problem)
				}
				log.Printf("%s %s panicked: %v\n%s", r.Method, r.URL.Path, problem, debug.Stack())
				writeJSON(w, 500, map[string]string{"error": "Something went wrong on our side. Please try again."})
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func (s *server) secure() bool { return strings.HasPrefix(s.cfg.clientURL, "https://") }
