package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

// The tests run the real server against a real, empty PostgreSQL. Nothing else leaves the machine.
var testDB *pgxpool.Pool

func TestMain(m *testing.M) {
	address := os.Getenv("TEST_DATABASE_URL")
	if address == "" {
		log.Fatal("Set TEST_DATABASE_URL to a PostgreSQL database that may be filled with test data, see README.md")
	}
	for range 2 { // starting twice must work
		var err error
		if testDB, err = openDB(context.Background(), address); err != nil {
			log.Fatal(err)
		}
	}
	os.Exit(m.Run())
}

type app struct {
	t   *testing.T
	s   *server
	url string

	mu    sync.Mutex
	mails []message
	// Answers for outside services. The key is the start of the address without https://
	outside map[string]func(r *http.Request, body string) (int, any)
}

func (a *app) RoundTrip(r *http.Request) (*http.Response, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	body := ""
	if r.Body != nil {
		data, _ := io.ReadAll(r.Body)
		body = string(data)
	}
	best := ""
	for prefix := range a.outside {
		if strings.HasPrefix(r.URL.Host+r.URL.Path, prefix) && len(prefix) > len(best) {
			best = prefix
		}
	}
	if best == "" {
		return nil, fmt.Errorf("unexpected request to %s%s", r.URL.Host, r.URL.Path)
	}
	status, answer := a.outside[best](r, body)
	text, ok := answer.(string)
	if !ok {
		data, _ := json.Marshal(answer)
		text = string(data)
	}
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(text)), Header: http.Header{}, Request: r}, nil
}

func (a *app) fake(prefix string, answer func(r *http.Request, body string) (int, any)) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.outside[prefix] = answer
}

func newApp(t *testing.T, change ...func(*config)) *app {
	t.Parallel()
	web := t.TempDir()
	for name, text := range map[string]string{
		"home.html": `<script src="/_next/static/a.js"></script><script>boot()</script>`, "404.html": "nothing here", "_next/static/a.js": "a", "payment/success.html": "paid",
	} {
		os.MkdirAll(filepath.Dir(filepath.Join(web, name)), 0o755)
		os.WriteFile(filepath.Join(web, name), []byte(text), 0o644)
	}
	models, _ := parseModels("")
	cfg := config{
		webDir: web, clientURL: "http://localhost:3001", encryptionKey: "test-only-encryption-key-0123456789", models: models,
		openRouterKey: "test", googleID: "g-id", googleSecret: "g-secret", twitchID: "tw-id", twitchSecret: "tw-secret",
		stripeKey: "sk_test_fake", stripeWebhookSecret: "whsec_test", stripePrice: "price_pro", betaCode: "private-code",
		emailUser: "owner@example.com", emailPass: "test", feedbackTo: "owner@example.com",
	}
	for _, f := range change {
		f(&cfg)
	}
	a := &app{t: t, outside: map[string]func(*http.Request, string) (int, any){}}
	a.s = newServer(cfg, testDB)
	a.s.http.Transport = a
	a.s.send = func(m message) error {
		a.mu.Lock()
		defer a.mu.Unlock()
		a.mails = append(a.mails, m)
		return nil
	}
	h, err := a.s.handler()
	if err != nil {
		t.Fatal(err)
	}
	web1 := httptest.NewServer(h)
	t.Cleanup(web1.Close)
	a.url = web1.URL
	return a
}

type reply struct {
	status  int
	text    string
	data    map[string]any
	headers http.Header
	cookies []*http.Cookie
}

func (r reply) session() string {
	for _, c := range r.cookies {
		if strings.HasSuffix(c.Name, "session") {
			return c.Value
		}
	}
	return ""
}

// get reads a nested field: get("stats", "followers")
func (r reply) get(path ...string) any {
	var value any = r.data
	for _, name := range path {
		fields, _ := value.(map[string]any)
		value = fields[name]
	}
	return value
}

var noRedirects = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (a *app) send(method, path, session string, body any, h headers) reply {
	a.t.Helper()
	var data []byte
	switch body := body.(type) {
	case nil:
	case string:
		data = []byte(body)
	default:
		data, _ = json.Marshal(body)
	}
	r, _ := http.NewRequest(method, a.url+path, bytes.NewReader(data))
	if session != "" {
		r.AddCookie(&http.Cookie{Name: a.s.cookieName("session"), Value: session})
	}
	for name, value := range h {
		r.Header.Set(name, value)
	}
	response, err := noRedirects.Do(r)
	if err != nil {
		a.t.Error(err)
		return reply{}
	}
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	result := reply{status: response.StatusCode, text: string(text), headers: response.Header, cookies: response.Cookies()}
	json.Unmarshal(text, &result.data)
	return result
}

func (a *app) api(method, path, session string, body any) reply {
	a.t.Helper()
	return a.send(method, "/api/v1"+path, session, body, nil)
}

type member struct{ id, email, session string }

func (a *app) member() member {
	a.t.Helper()
	_, hash := randomToken()
	m := member{email: fmt.Sprintf("%x@example.com", hash[:8])}
	if err := testDB.QueryRow(context.Background(), `INSERT INTO users (email, email_verified) VALUES ($1, true) RETURNING id`, m.email).Scan(&m.id); err != nil {
		a.t.Fatal(err)
	}
	w := httptest.NewRecorder()
	if err := a.s.startSession(context.Background(), w, m.id); err != nil {
		a.t.Fatal(err)
	}
	m.session = w.Result().Cookies()[0].Value
	return m
}

func (a *app) exec(sql string, args ...any) {
	a.t.Helper()
	if _, err := testDB.Exec(context.Background(), sql, args...); err != nil {
		a.t.Fatal(err)
	}
}

func (a *app) value(sql string, args ...any) string {
	a.t.Helper()
	var text string
	if err := testDB.QueryRow(context.Background(), `SELECT coalesce((`+sql+`)::text, '')`, args...).Scan(&text); err != nil {
		a.t.Fatal(err)
	}
	return text
}

func (a *app) makePro(m member) { a.exec(`UPDATE users SET is_pro = true WHERE id = $1`, m.id) }

func equal(t *testing.T, got, want any, about ...any) {
	t.Helper()
	g, _ := json.Marshal(got)
	w, _ := json.Marshal(want)
	if !bytes.Equal(g, w) {
		t.Errorf("%v got %s, want %s", about, g, w)
	}
}

// atOnce runs the same call n times at the same time.
func atOnce(n int, run func(i int) reply) []reply {
	replies := make([]reply, n)
	var wait sync.WaitGroup
	for i := range n {
		wait.Go(func() { replies[i] = run(i) })
	}
	wait.Wait()
	return replies
}

func count(replies []reply, status int) (n int) {
	for _, r := range replies {
		if r.status == status {
			n++
		}
	}
	return n
}

type aiCall struct {
	Model     string        `json:"model"`
	MaxTokens int           `json:"max_tokens"`
	Messages  []chatMessage `json:"messages"`
}

// fakeAI replaces the AI service. The calls it received are in the returned list.
func (a *app) fakeAI(status int, answer func(aiCall) string) *[]aiCall {
	calls := &[]aiCall{}
	a.fake("openrouter.ai/", func(_ *http.Request, body string) (int, any) {
		var c aiCall
		json.Unmarshal([]byte(body), &c)
		*calls = append(*calls, c)
		if status != 200 {
			return status, "secret provider detail"
		}
		return 200, object{"choices": list{object{"message": object{"content": answer(c)}}}}
	})
	return calls
}

func always(text string) func(aiCall) string { return func(aiCall) string { return text } }

func form(body string) url.Values {
	values, _ := url.ParseQuery(body)
	return values
}
