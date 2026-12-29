// backend/utils/subscription.js
const { db, FieldValue } = require('../config/firebase');
const { stripe } = require('../config/stripe');

// past_due keeps access while Stripe retries the card; Stripe then moves it to canceled or unpaid.
const PAID_STATUSES = ['active', 'trialing', 'past_due'];

// Copies the subscription's current state from Stripe to the user. Events can arrive twice or in the wrong
// order, so an event only says "look again": asking Stripe inside the transaction makes the last write the newest state.
async function syncSubscription(subscriptionId, uidFromCheckout) {
  const users = db.collection('users');
  let uid = uidFromCheckout || (await stripe.subscriptions.retrieve(subscriptionId)).metadata?.uid;
  if (!uid) {
    // Subscriptions sold before uid was stored on them
    const match = await users.where('subscriptionId', '==', subscriptionId).limit(1).get();
    if (match.empty) return console.log(`[Stripe] Subscription ${subscriptionId} belongs to no user here, ignored.`);
    uid = match.docs[0].id;
  }

  await db.runTransaction(async (tx) => {
    const user = (await tx.get(users.doc(uid))).data() || {};
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    const paid = PAID_STATUSES.includes(subscription.status);
    // The end of an old subscription must not switch off a newer one.
    if (!paid && user.subscriptionId && user.subscriptionId !== subscriptionId) return;

    tx.set(users.doc(uid), {
      isPro: paid || user.plan === 'beta_tester',
      subscriptionId,
      subscriptionStatus: subscription.status,
      stripeCustomerId: subscription.customer,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  });
}

module.exports = { syncSubscription, PAID_STATUSES };
