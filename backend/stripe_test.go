package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"path"
	"strings"
	"testing"
	"time"
)

func stripeHeader(payload, secret string, at time.Time) string {
	mac := hmac.New(sha256.New, []byte(secret))
	fmt.Fprintf(mac, "%d.%s", at.Unix(), payload)
	return fmt.Sprintf("t=%d,v1=%s", at.Unix(), hex.EncodeToString(mac.Sum(nil)))
}

func (a *app) event(kind string, about object) int {
	a.t.Helper()
	payload, _ := json.Marshal(object{"id": "evt_1", "object": "event", "type": kind, "data": object{"object": about}})
	return a.send("POST", "/api/v1/stripe/webhook", "", string(payload), headers{"Stripe-Signature": stripeHeader(string(payload), "whsec_test", time.Now())}).status
}

// fakeSubscriptions answers with what Stripe itself currently says about each subscription.
func (a *app) fakeSubscriptions() map[string]object {
	all := map[string]object{}
	a.fake("api.stripe.com/v1/subscriptions/", func(r *http.Request, _ string) (int, any) {
		found := all[path.Base(r.URL.Path)]
		if found == nil {
			return 500, "down"
		}
		return 200, found
	})
	return all
}

func (a *app) pro(m member) string { return a.value(`SELECT is_pro FROM users WHERE id = $1`, m.id) }

func about(id string, m member) object { return object{"id": id, "metadata": object{"uid": m.id}} }

func TestWebhookSignature(t *testing.T) {
	a := newApp(t)
	m := a.member()
	a.fakeSubscriptions()["sub"] = object{"status": "active"}
	payload := `{"type":"customer.subscription.updated","data":{"object":{"id":"sub","metadata":{"uid":"` + m.id + `"}}}}`
	good := stripeHeader(payload, "whsec_test", time.Now())
	for name, try := range map[string][2]string{
		"none": {payload, ""}, "other secret": {payload, stripeHeader(payload, "whsec_other", time.Now())},
		"changed": {strings.Replace(payload, "updated", "created", 1), good}, "replayed": {payload, stripeHeader(payload, "whsec_test", time.Now().Add(-time.Hour))},
	} {
		equal(t, a.send("POST", "/api/v1/stripe/webhook", "", try[0], headers{"Stripe-Signature": try[1]}).status, 400, name)
	}
	equal(t, a.pro(m), "false")
	equal(t, a.send("POST", "/api/v1/stripe/webhook", "", payload, headers{"Stripe-Signature": good + ",v1=old"}).status, 200)
	equal(t, a.pro(m), "true")
}

func TestPayingAndCancelling(t *testing.T) {
	a := newApp(t)
	m := a.member()
	subscriptions := a.fakeSubscriptions()
	subscriptions["sub_a"] = object{"status": "active", "customer": "cus_1"}
	session := object{"id": "cs_1", "subscription": "sub_a", "metadata": object{"uid": m.id}}
	for range 2 {
		equal(t, a.event("checkout.session.completed", session), 200)
	}
	equal(t, a.pro(m), "true")
	subscriptions["sub_a"] = object{"status": "canceled"}
	a.event("customer.subscription.deleted", about("sub_a", m))
	equal(t, a.pro(m), "false")
	a.event("checkout.session.completed", session) // the first event arrives again, late
	equal(t, a.pro(m), "false")
	equal(t, a.event("invoice.paid", object{"id": "in_1", "subscription": object{"x": 1}}), 200, "events we do not use")
}

func TestSubscriptionStates(t *testing.T) {
	a := newApp(t)
	m := a.member()
	subscriptions := a.fakeSubscriptions()
	for _, step := range [][2]string{{"incomplete", "false"}, {"active", "true"}, {"past_due", "true"}, {"unpaid", "false"}} {
		subscriptions["sub_f"] = object{"status": step[0]}
		a.event("customer.subscription.updated", about("sub_f", m))
		equal(t, a.pro(m), step[1], step[0])
	}
}

func TestOldSubscriptionEndsAfterNewOne(t *testing.T) {
	a := newApp(t)
	m := a.member()
	subscriptions := a.fakeSubscriptions()
	subscriptions["sub_new"], subscriptions["sub_old"] = object{"status": "active"}, object{"status": "canceled"}
	a.event("customer.subscription.created", about("sub_new", m))
	a.event("customer.subscription.deleted", about("sub_old", m))
	equal(t, a.value(`SELECT subscription_id FROM users WHERE is_pro AND id = $1`, m.id), "sub_new")
}

func TestSubscriptionWithoutUser(t *testing.T) {
	a := newApp(t)
	m := a.member()
	id := "sub_" + m.id
	a.exec(`UPDATE users SET is_pro = true, subscription_id = $2, subscription_status = 'active' WHERE id = $1`, m.id, id)
	subscriptions := a.fakeSubscriptions()
	subscriptions[id], subscriptions["sub_unknown"] = object{"status": "canceled"}, object{"status": "active"}
	a.event("customer.subscription.deleted", object{"id": id})
	equal(t, a.pro(m), "false")
	equal(t, a.event("checkout.session.completed", object{"subscription": "sub_unknown"}), 200)
	equal(t, a.event("customer.subscription.updated", object{"id": "sub_unknown", "metadata": object{"uid": "old-firebase-id"}}), 200)
}

func TestStripeOutage(t *testing.T) {
	a := newApp(t)
	a.fakeSubscriptions()
	equal(t, a.event("customer.subscription.updated", about("sub_x", a.member())), 500, "so Stripe sends it again")
}

func TestCheckout(t *testing.T) {
	a := newApp(t)
	m := a.member()
	sent := ""
	a.fake("api.stripe.com/v1/checkout/sessions", func(_ *http.Request, body string) (int, any) {
		sent = body
		return 200, object{"url": "https://checkout.example"}
	})
	equal(t, a.api("POST", "/stripe/create-checkout-session", m.session, object{"priceId": "price_cheap"}).data["url"], "https://checkout.example")
	f := form(sent)
	equal(t, []string{f.Get("line_items[0][price]"), f.Get("subscription_data[metadata][uid]"), f.Get("cancel_url"), f.Get("customer_email")},
		[]string{"price_pro", m.id, "http://localhost:3001/pricing", m.email})
	a.exec(`UPDATE users SET is_pro = true, subscription_id = 'sub_1', subscription_status = 'active' WHERE id = $1`, m.id)
	equal(t, a.api("POST", "/stripe/create-checkout-session", m.session, nil).status, 409)
}

func TestBetaCode(t *testing.T) {
	a := newApp(t)
	m := a.member()
	try := func(a *app, m member, code any) int {
		return a.api("POST", "/stripe/bypass", m.session, object{"code": code}).status
	}
	equal(t, []int{try(a, m, "BETA_TESTER_2025"), try(a, m, ""), try(a, m, nil), try(a, m, "private-code")}, []int{403, 403, 403, 200})
	plan := a.api("GET", "/stripe/plan", m.session, nil)
	equal(t, []any{plan.data["isPro"], plan.data["isBetaTester"], plan.data["dailyGenerationLimit"]}, []any{true, true, nil})
	try(a, m, "guess")
	equal(t, try(a, m, "guess"), 429)

	a.fakeSubscriptions()["sub_beta"] = object{"status": "canceled"}
	a.event("customer.subscription.deleted", about("sub_beta", m))
	equal(t, a.pro(m), "true", "beta access survives a cancelled subscription")
}

func TestPublishedOrMissingBetaCode(t *testing.T) {
	for _, code := range []string{"BETA_TESTER_2025", ""} {
		t.Run(code, func(t *testing.T) {
			a := newApp(t, func(c *config) { c.betaCode = code })
			equal(t, a.api("POST", "/stripe/bypass", a.member().session, object{"code": code}).status, 403)
		})
	}
}
