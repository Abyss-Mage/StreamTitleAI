const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { db, FieldValue } = require('../config/firebase');
const { stripe } = require('../config/stripe');
const { CLIENT_URL } = require('../config/client');
const { verifyApiToken } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { httpError } = require('../utils/httpError');
const { getPlan } = require('../utils/plan');
const { PAID_STATUSES } = require('../utils/subscription');

router.use(verifyApiToken);

// GET /api/v1/stripe/plan
// The user's plan and today's usage, for the pricing and payment pages
router.get('/plan', async (req, res) => {
  res.json(await getPlan(req.user.uid));
});

// 1. Create Checkout Session
// POST /api/v1/stripe/create-checkout-session
router.post('/create-checkout-session', rateLimit({ windowMs: 60_000, max: 10 }), async (req, res) => {
  // The price is ours to choose: a price sent by the browser could be any cheaper one in the Stripe account.
  const price = process.env.STRIPE_PRICE_ID;
  if (!stripe || !price) throw httpError(503, 'Payments are not available right now.');

  const { uid, email } = req.user;
  const user = (await db.collection('users').doc(uid).get()).data();
  if (user?.subscriptionId && PAID_STATUSES.includes(user.subscriptionStatus)) {
    throw httpError(409, 'You already have a Pro subscription.');
  }

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'subscription',
      ...(user?.stripeCustomerId ? { customer: user.stripeCustomerId } : { customer_email: email }),
      // Add metadata so we know WHO paid in the webhook, for this session and for later changes
      metadata: { uid },
      subscription_data: { metadata: { uid } },
      line_items: [{ price, quantity: 1 }],
      success_url: `${CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${CLIENT_URL}/pricing`,
    });
    res.json({ url: session.url });
  } catch (error) {
    console.error('Stripe Checkout Error:', error.message);
    throw httpError(502, 'Could not start the checkout. Please try again.');
  }
});

// POST /api/v1/stripe/bypass
// Free Pro access for testers. Off unless the owner sets BETA_ACCESS_CODE.
router.post('/bypass', rateLimit({ windowMs: 15 * 60_000, max: 5 }), async (req, res) => {
  const expected = process.env.BETA_ACCESS_CODE;
  const hash = (text) => crypto.createHash('sha256').update(String(text)).digest();
  // BETA_TESTER_2025 was published in this repository, so it is refused even if it is still configured.
  if (!expected || expected === 'BETA_TESTER_2025' || !crypto.timingSafeEqual(hash(req.body.code), hash(expected))) {
    throw httpError(403, 'Invalid code.');
  }

  // The plan is kept apart from the subscription fields, so one does not overwrite the other.
  await db.collection('users').doc(req.user.uid).set({
    isPro: true,
    plan: 'beta_tester',
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  res.json({ success: true, message: 'Beta access granted!' });
});

module.exports = router;
