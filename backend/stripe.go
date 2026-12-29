package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const stripeAPI = "https://api.stripe.com/v1/"

// past_due keeps access while Stripe retries the card; Stripe then moves it to canceled or unpaid.
var paidStatuses = []string{"active", "trialing", "past_due"}

func (s *server) stripeHeaders() headers {
	h := bearer(s.cfg.stripeKey)
	h["Stripe-Version"] = "2024-06-20" // the answers keep this form whatever the account's default is
	return h
}

func (s *server) checkout(w http.ResponseWriter, r *http.Request, u user) error {
	// The price is ours to choose: a price sent by the browser could be any cheaper one in the Stripe account.
	if s.cfg.stripeKey == "" || s.cfg.stripePrice == "" {
		return fail(503, "Payments are not available right now.")
	}
	var subscription, status, customer string
	err := s.db.QueryRow(r.Context(), `
		SELECT coalesce(subscription_id, ''), coalesce(subscription_status, ''), coalesce(stripe_customer_id, '') FROM users WHERE id = $1`, u.ID).
		Scan(&subscription, &status, &customer)
	if err != nil {
		return err
	}
	if subscription != "" && slices.Contains(paidStatuses, status) {
		return fail(409, "You already have a Pro subscription.")
	}
	form := url.Values{
		"mode": {"subscription"}, "payment_method_types[0]": {"card"},
		"line_items[0][price]": {s.cfg.stripePrice}, "line_items[0][quantity]": {"1"},
		// So the webhook knows who paid, for this session and for later changes
		"metadata[uid]": {u.ID}, "subscription_data[metadata][uid]": {u.ID},
		"success_url": {s.cfg.clientURL + "/payment/success?session_id={CHECKOUT_SESSION_ID}"},
		"cancel_url":  {s.cfg.clientURL + "/pricing"},
	}
	if customer != "" {
		form.Set("customer", customer)
	} else {
		form.Set("customer_email", u.Email)
	}
	var session struct {
		URL string `json:"url"`
	}
	if err := s.postForm(r.Context(), 15*time.Second, stripeAPI+"checkout/sessions", form, s.stripeHeaders(), &session); err != nil {
		log.Println("Stripe checkout failed:", err)
		return fail(502, "Could not start the checkout. Please try again.")
	}
	return writeJSON(w, 200, session)
}

// redeemBeta gives testers Pro for free. Off unless the owner sets BETA_ACCESS_CODE.
func (s *server) redeemBeta(w http.ResponseWriter, r *http.Request, u user) error {
	var in struct{ Code string }
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	given, expected := sha256.Sum256([]byte(in.Code)), sha256.Sum256([]byte(s.cfg.betaCode))
	// BETA_TESTER_2025 was published in this repository, so it is refused even if it is still configured.
	if s.cfg.betaCode == "" || s.cfg.betaCode == "BETA_TESTER_2025" || subtle.ConstantTimeCompare(given[:], expected[:]) != 1 {
		return fail(403, "Invalid code.")
	}
	// The plan is kept apart from the subscription fields, so one does not overwrite the other.
	if _, err := s.db.Exec(r.Context(), `UPDATE users SET is_pro = true, plan = 'beta_tester' WHERE id = $1`, u.ID); err != nil {
		return err
	}
	return writeJSON(w, 200, success)
}

// signedByStripe checks the "t=<time>,v1=<signature>" header. There can be several signatures while a secret is being replaced.
func signedByStripe(payload []byte, header, secret string, now time.Time) bool {
	var sent string
	var signatures []string
	for part := range strings.SplitSeq(header, ",") {
		switch name, value, _ := strings.Cut(strings.TrimSpace(part), "="); name {
		case "t":
			sent = value
		case "v1":
			signatures = append(signatures, value)
		}
	}
	seconds, err := strconv.ParseInt(sent, 10, 64)
	if err != nil || now.Sub(time.Unix(seconds, 0)).Abs() > 5*time.Minute { // an old event could be a replay
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(sent + "."))
	mac.Write(payload)
	expected := []byte(hex.EncodeToString(mac.Sum(nil)))
	return slices.ContainsFunc(signatures, func(given string) bool { return hmac.Equal(expected, []byte(given)) })
}

func (s *server) stripeWebhook(w http.ResponseWriter, r *http.Request) error {
	if s.cfg.stripeKey == "" || s.cfg.stripeWebhookSecret == "" {
		log.Println("Stripe webhook received, but STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET is not set")
		return fail(503, "Payments are not configured.")
	}
	payload, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil || !signedByStripe(payload, r.Header.Get("Stripe-Signature"), s.cfg.stripeWebhookSecret, time.Now()) {
		return fail(400, "Webhook signature check failed.")
	}
	var event struct {
		ID   string `json:"id"`
		Type string `json:"type"`
		Data struct {
			Object struct {
				ID           string            `json:"id"`
				Subscription string            `json:"subscription"`
				Metadata     map[string]string `json:"metadata"`
			} `json:"object"`
		} `json:"data"`
	}
	// Other kinds of events can have other field types. They are not ours to handle.
	parseErr := json.Unmarshal(payload, &event)
	object, subscription := event.Data.Object, ""
	switch {
	case event.Type == "checkout.session.completed":
		subscription = object.Subscription
	case strings.HasPrefix(event.Type, "customer.subscription."):
		subscription = object.ID
	}
	if subscription != "" || (parseErr != nil && event.Type == "") {
		if parseErr == nil {
			parseErr = s.syncSubscription(r.Context(), subscription, object.Metadata["uid"])
		}
		if parseErr != nil {
			log.Printf("Stripe %s %s failed: %v", event.Type, event.ID, parseErr)
			return fail(500, "Could not process the event.") // Stripe sends it again later
		}
	}
	return writeJSON(w, 200, success)
}

type stripeSubscription struct {
	Status   string            `json:"status"`
	Customer string            `json:"customer"`
	Metadata map[string]string `json:"metadata"`
}

func (s *server) getSubscription(ctx context.Context, id string) (found stripeSubscription, err error) {
	err = s.getJSON(ctx, 10*time.Second, stripeAPI+"subscriptions/"+url.PathEscape(id), nil, s.stripeHeaders(), &found)
	return found, err
}

// syncSubscription copies the subscription's current state from Stripe to the user. Events can arrive twice or in the
// wrong order, so an event only says "look again": asking Stripe while the user is locked makes the last write the newest state.
func (s *server) syncSubscription(ctx context.Context, id, uid string) error {
	if uid == "" {
		found, err := s.getSubscription(ctx, id)
		if err != nil {
			return err
		}
		uid = found.Metadata["uid"]
	}
	return pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		var plan, current string
		err := tx.QueryRow(ctx, `
			SELECT id, coalesce(plan, ''), coalesce(subscription_id, '') FROM users
			WHERE id::text = $1 OR ($1 = '' AND subscription_id = $2) LIMIT 1 FOR UPDATE`, uid, id).Scan(&uid, &plan, &current)
		if errors.Is(err, pgx.ErrNoRows) {
			log.Printf("Stripe subscription %s belongs to no user here, ignored", id)
			return nil
		}
		if err != nil {
			return err
		}
		found, err := s.getSubscription(ctx, id)
		if err != nil {
			return err
		}
		paid := slices.Contains(paidStatuses, found.Status)
		// The end of an old subscription must not switch off a newer one.
		if !paid && current != "" && current != id {
			return nil
		}
		_, err = tx.Exec(ctx, `UPDATE users SET is_pro = $2, subscription_id = $3, subscription_status = $4, stripe_customer_id = $5 WHERE id = $1`,
			uid, paid || plan == "beta_tester", id, found.Status, found.Customer)
		return err
	})
}
