const express = require('express');
const router = express.Router();
const { stripe } = require('../config/stripe');
const { syncSubscription } = require('../utils/subscription');

const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

router.post('/', async (req, res) => {
  if (!stripe || !endpointSecret) {
    console.error('[Stripe] Webhook received, but STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET is not set.');
    return res.status(503).send('Payments are not configured.');
  }

  let event;
  try {
    // Verify the event came from Stripe
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], endpointSecret);
  } catch (err) {
    console.error(`Webhook Error: ${err.message}`);
    return res.status(400).send('Webhook signature check failed.');
  }

  const object = event.data.object;
  try {
    if (event.type === 'checkout.session.completed') {
      if (object.subscription) await syncSubscription(object.subscription, object.metadata?.uid);
    } else if (event.type.startsWith('customer.subscription.')) {
      await syncSubscription(object.id, object.metadata?.uid);
    }
  } catch (err) {
    console.error(`[Stripe] ${event.type} ${event.id} failed:`, err.message);
    return res.status(500).send('Could not process the event.'); // Stripe sends it again later
  }

  // Return a 200 response to acknowledge receipt of the event
  res.send();
});

module.exports = router;
