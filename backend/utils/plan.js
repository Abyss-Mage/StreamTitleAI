// backend/utils/plan.js
// The limits promised on the pricing page, enforced here because the browser cannot be trusted with them.
const { db } = require('../config/firebase');
const { httpError } = require('./httpError');

const FREE_DAILY_GENERATIONS = 5;
const FREE_PROFILES = 1;

const userRef = (uid) => db.collection('users').doc(uid);
const today = () => new Date().toISOString().split('T')[0];
const usedToday = (user) => (user?.usage?.date === today() ? user.usage.count : 0);

async function getPlan(uid) {
  const user = (await userRef(uid).get()).data();
  const isPro = user?.isPro === true;
  return {
    isPro,
    isBetaTester: user?.plan === 'beta_tester',
    generationsUsedToday: usedToday(user),
    dailyGenerationLimit: isPro ? null : FREE_DAILY_GENERATIONS,
  };
}

async function requirePro(req, res, next) {
  if (!(await getPlan(req.user.uid)).isPro) {
    throw httpError(402, 'This feature is part of the Pro plan. Upgrade on the Pricing page to use it.', 'upgrade');
  }
  next();
}

// Moves today's counter by one in a transaction, so simultaneous requests cannot pass the limit together.
async function countGeneration(uid, step, date = today()) {
  return db.runTransaction(async (tx) => {
    const user = (await tx.get(userRef(uid))).data();
    if (user?.isPro === true && step > 0) return false;
    const count = user?.usage?.date === date ? user.usage.count : 0;
    if (step > 0 && count >= FREE_DAILY_GENERATIONS) {
      throw httpError(402, `You have used your ${FREE_DAILY_GENERATIONS} free AI generations for today. They reset at midnight UTC, or upgrade to Pro for unlimited use.`, 'upgrade');
    }
    if (step < 0 && user?.usage?.date !== date) return false; // a new day has started, nothing to give back
    tx.set(userRef(uid), { usage: { date, count: Math.max(0, count + step) } }, { merge: true });
    return true;
  });
}

// Wraps a route: takes one generation before it runs, gives it back if the route throws.
const metered = (handler) => async (req, res) => {
  const date = today();
  const counted = await countGeneration(req.user.uid, 1, date);
  try {
    await handler(req, res);
  } catch (error) {
    if (counted) {
      await countGeneration(req.user.uid, -1, date).catch((e) => console.error('Could not return a generation:', e.message));
    }
    throw error;
  }
};

module.exports = { getPlan, requirePro, metered, FREE_PROFILES };
