// null when payments are not configured, so the rest of the app still runs.
const key = process.env.STRIPE_SECRET_KEY;

module.exports = { stripe: key ? require('stripe')(key, { timeout: 10000, maxNetworkRetries: 1 }) : null };
