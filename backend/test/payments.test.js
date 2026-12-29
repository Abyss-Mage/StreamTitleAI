const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { db, stripe, start, stop, newUser, call } = require('./setup');

before(start);
after(stop);

const userDoc = async (uid) => (await db.collection('users').doc(uid).get()).data();

// What Stripe itself currently says about each subscription
const subscriptions = {};
stripe.subscriptions.retrieve = async (id) => ({ id, metadata: {}, customer: 'cus_1', ...subscriptions[id] });

async function sendEvent(type, object, { secret = process.env.STRIPE_WEBHOOK_SECRET, tamper } = {}) {
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object } });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
  return call('POST', '/stripe/webhook', { raw: tamper ? tamper(payload) : payload, headers: { 'stripe-signature': signature } });
}

test('webhook refuses missing, wrong and mismatching signatures', async () => {
  const uid = newUser();
  const session = { subscription: 'sub_sig', metadata: { uid } };
  subscriptions.sub_sig = { status: 'active' };
  assert.equal((await call('POST', '/stripe/webhook', { body: { type: 'checkout.session.completed', data: { object: session } } })).status, 400);
  assert.equal((await sendEvent('checkout.session.completed', session, { secret: 'whsec_other' })).status, 400);
  assert.equal((await sendEvent('checkout.session.completed', session, { tamper: (p) => p.replace(uid, 'someone-else') })).status, 400);
  assert.equal(await userDoc(uid), undefined);
});

test('paying unlocks Pro, a repeated event changes nothing, cancelling ends it', async () => {
  const uid = newUser();
  subscriptions.sub_a = { status: 'active', metadata: { uid } };
  for (let i = 0; i < 2; i++) {
    assert.equal((await sendEvent('checkout.session.completed', { subscription: 'sub_a', metadata: { uid } })).status, 200);
  }
  assert.equal((await userDoc(uid)).isPro, true);

  subscriptions.sub_a.status = 'canceled';
  await sendEvent('customer.subscription.deleted', { id: 'sub_a', metadata: { uid } });
  assert.equal((await userDoc(uid)).isPro, false);

  // The first event arrives again, late
  await sendEvent('checkout.session.completed', { subscription: 'sub_a', metadata: { uid } });
  assert.equal((await userDoc(uid)).isPro, false);
});

test('an unfinished payment does not unlock Pro, a failed renewal ends it once Stripe gives up', async () => {
  const uid = newUser();
  const event = { id: 'sub_f', metadata: { uid } };
  for (const [status, isPro] of [['incomplete', false], ['active', true], ['past_due', true], ['unpaid', false]]) {
    subscriptions.sub_f = { status };
    await sendEvent('customer.subscription.updated', event);
    assert.equal((await userDoc(uid)).isPro, isPro, status);
  }
});

test('the end of an old subscription keeps a newer one', async () => {
  const uid = newUser();
  subscriptions.sub_new = { status: 'active' };
  subscriptions.sub_old = { status: 'canceled' };
  await sendEvent('customer.subscription.created', { id: 'sub_new', metadata: { uid } });
  await sendEvent('customer.subscription.deleted', { id: 'sub_old', metadata: { uid } });
  assert.deepEqual((({ isPro, subscriptionId }) => ({ isPro, subscriptionId }))(await userDoc(uid)), { isPro: true, subscriptionId: 'sub_new' });
});

test('subscriptions sold before uid was stored on them are found by id, unknown ones are ignored', async () => {
  const uid = newUser();
  await db.collection('users').doc(uid).set({ isPro: true, subscriptionId: `sub_${uid}`, subscriptionStatus: 'active' });
  subscriptions[`sub_${uid}`] = { status: 'canceled' };
  await sendEvent('customer.subscription.deleted', { id: `sub_${uid}`, metadata: {} });
  assert.equal((await userDoc(uid)).isPro, false);

  subscriptions.sub_unknown = { status: 'active' };
  assert.equal((await sendEvent('checkout.session.completed', { subscription: 'sub_unknown', metadata: {} })).status, 200);
});

test('a Stripe outage answers 500, so Stripe sends the event again', async () => {
  const retrieve = stripe.subscriptions.retrieve;
  stripe.subscriptions.retrieve = async () => { throw new Error('down'); };
  assert.equal((await sendEvent('customer.subscription.updated', { id: 'sub_x', metadata: { uid: newUser() } })).status, 500);
  stripe.subscriptions.retrieve = retrieve;
});

test('checkout uses the price set on the server and refuses a second subscription', async () => {
  const uid = newUser();
  let created;
  stripe.checkout.sessions.create = async (options) => { created = options; return { url: 'https://checkout.example' }; };
  const { data } = await call('POST', '/stripe/create-checkout-session', { uid, body: { priceId: 'price_cheap' } });
  assert.equal(data.url, 'https://checkout.example');
  assert.equal(created.line_items[0].price, 'price_pro');
  assert.equal(created.subscription_data.metadata.uid, uid);
  assert.equal(created.cancel_url, 'http://localhost/pricing');

  await db.collection('users').doc(uid).set({ isPro: true, subscriptionId: 'sub_1', subscriptionStatus: 'active' });
  assert.equal((await call('POST', '/stripe/create-checkout-session', { uid })).status, 409);
});

test('beta access needs the private code and survives a cancelled subscription', async () => {
  const uid = newUser();
  for (const code of ['BETA_TESTER_2025', '', undefined, { a: 1 }]) {
    assert.equal((await call('POST', '/stripe/bypass', { uid, body: { code } })).status, 403);
  }
  assert.equal((await call('POST', '/stripe/bypass', { uid, body: { code: 'private-code' } })).status, 200);
  assert.equal((await call('GET', '/stripe/plan', { uid })).data.isPro, true);
  assert.equal((await call('POST', '/stripe/bypass', { uid, body: { code: 'guess' } })).status, 429);

  subscriptions.sub_beta = { status: 'canceled' };
  await sendEvent('customer.subscription.deleted', { id: 'sub_beta', metadata: { uid } });
  assert.equal((await userDoc(uid)).isPro, true);

  const other = newUser();
  process.env.BETA_ACCESS_CODE = 'BETA_TESTER_2025';
  assert.equal((await call('POST', '/stripe/bypass', { uid: other, body: { code: 'BETA_TESTER_2025' } })).status, 403);
  delete process.env.BETA_ACCESS_CODE;
  assert.equal((await call('POST', '/stripe/bypass', { uid: other, body: { code: 'undefined' } })).status, 403);
  process.env.BETA_ACCESS_CODE = 'private-code';
});
