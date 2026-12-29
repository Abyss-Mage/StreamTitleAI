// StreamTitle.AI server: the API under /api/v1 and the prebuilt website.
package main

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schema string

type config struct {
	databaseURL, port, webDir string
	clientURL                 string // where users open the app, without a trailing slash
	trustProxy                bool
	encryptionKey             string

	openRouterKey, curseForgeKey string
	models                       []aiModel

	googleID, googleSecret string
	twitchID, twitchSecret string

	stripeKey, stripeWebhookSecret, stripePrice string
	betaCode                                    string

	smtpHost, emailUser, emailPass, feedbackTo string
}

func env(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}

func loadConfig() (config, error) {
	c := config{
		databaseURL:         env("DATABASE_URL", ""),
		port:                env("PORT", "3001"),
		webDir:              env("WEB_DIR", "../frontend/out"),
		trustProxy:          env("TRUST_PROXY", "") == "true",
		encryptionKey:       env("TOKEN_ENCRYPTION_KEY", ""),
		openRouterKey:       env("OPENROUTER_API_KEY", ""),
		curseForgeKey:       env("CURSEFORGE_API_KEY", ""),
		googleID:            env("GOOGLE_CLIENT_ID", ""),
		googleSecret:        env("GOOGLE_CLIENT_SECRET", ""),
		twitchID:            env("TWITCH_CLIENT_ID", ""),
		twitchSecret:        env("TWITCH_CLIENT_SECRET", ""),
		stripeKey:           env("STRIPE_SECRET_KEY", ""),
		stripeWebhookSecret: env("STRIPE_WEBHOOK_SECRET", ""),
		stripePrice:         env("STRIPE_PRICE_ID", ""),
		betaCode:            env("BETA_ACCESS_CODE", ""),
		smtpHost:            env("SMTP_HOST", "smtp.gmail.com"),
		emailUser:           env("EMAIL_USER", ""),
		emailPass:           env("EMAIL_PASS", ""),
	}
	c.feedbackTo = env("FEEDBACK_TO", c.emailUser)
	if c.databaseURL == "" {
		return c, errors.New("DATABASE_URL must be set, see .env.example")
	}
	if len(c.encryptionKey) < 32 || c.encryptionKey == strings.Repeat("a", 64) {
		return c, errors.New("TOKEN_ENCRYPTION_KEY must be a private random value of at least 32 characters (try: openssl rand -hex 32)")
	}
	address, err := url.Parse(env("CLIENT_URL", "http://localhost:"+c.port))
	if err != nil || address.Host == "" || (address.Scheme != "http" && address.Scheme != "https") {
		return c, errors.New("CLIENT_URL must look like https://app.example.com")
	}
	c.clientURL = address.Scheme + "://" + address.Host
	c.models, err = parseModels(env("AI_MODELS", ""))
	return c, err
}

func openDB(ctx context.Context, address string) (*pgxpool.Pool, error) {
	db, err := pgxpool.New(ctx, address)
	if err != nil {
		return nil, err
	}
	// The database container may still be starting.
	for attempt := 0; ; attempt++ {
		if err = db.Ping(ctx); err == nil {
			break
		}
		if attempt == 30 {
			return nil, fmt.Errorf("database does not answer: %w", err)
		}
		time.Sleep(time.Second)
	}
	// The lock stops two servers that start together from creating the same table twice.
	_, err = db.Exec(ctx, "BEGIN; SELECT pg_advisory_xact_lock(4593);\n"+schema+"\nCOMMIT;")
	return db, err
}

func (s *server) cleanUp(ctx context.Context) {
	for {
		_, err := s.db.Exec(ctx, `
			DELETE FROM sessions WHERE expires_at < now();
			DELETE FROM email_tokens WHERE expires_at < now();
			DELETE FROM users WHERE NOT email_verified AND created_at < now() - interval '7 days';`)
		if err != nil {
			log.Println("clean-up failed:", err)
		}
		time.Sleep(time.Hour)
	}
}

func main() {
	// For the container health check: the image has no shell or curl.
	if len(os.Args) > 1 && os.Args[1] == "health" {
		client := http.Client{Timeout: 3 * time.Second}
		response, err := client.Get("http://127.0.0.1:" + env("PORT", "3001") + "/healthz")
		if err != nil || response.StatusCode != http.StatusOK {
			os.Exit(1)
		}
		return
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	cfg, err := loadConfig()
	if err != nil {
		log.Fatal(err)
	}
	db, err := openDB(ctx, cfg.databaseURL)
	if err != nil {
		log.Fatal(err)
	}
	s := newServer(cfg, db)
	handler, err := s.handler()
	if err != nil {
		log.Fatal(err)
	}
	go s.cleanUp(ctx)

	web := &http.Server{
		Addr:              ":" + cfg.port,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      180 * time.Second, // AI answers are slow
		IdleTimeout:       2 * time.Minute,
	}
	go func() {
		<-ctx.Done()
		// Requests that are being answered may finish.
		timeout, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		web.Shutdown(timeout)
	}()
	log.Printf("StreamTitle.AI is running on port %s for %s", cfg.port, cfg.clientURL)
	if err := web.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
	<-time.After(100 * time.Millisecond)
	s.mails.Wait()
}
