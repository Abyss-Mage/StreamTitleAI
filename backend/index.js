require('dotenv').config({ quiet: true });
const express = require('express');
const cors = require('cors');
const { CLIENT_URL } = require('./config/client');

// Import Routers
const apiRoutes = require('./routes');
const stripeWebhookRoute = require('./routes/stripe-webhook');
const stripeRoutes = require('./routes/stripe');
const twitchRoutes = require('./routes/twitch');
const feedbackRoutes = require('./routes/feedback');

const app = express();
const port = process.env.PORT || 3001;

// --- Middleware ---
app.disable('x-powered-by');
// Which proxies may tell us the visitor's IP address (used for rate limits). The Next.js server runs on this machine.
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback');
app.use(cors({ origin: CLIENT_URL }));

// 2. Mount Stripe Webhook FIRST (Needs Raw Body)
// This must be defined before express.json()
app.use('/api/v1/stripe/webhook', express.raw({ type: 'application/json' }), stripeWebhookRoute);

// 3. Global JSON Parser (For everything else)
app.use(express.json());
app.use((req, res, next) => { req.body ??= {}; next(); }); // Express 5 leaves it undefined without a JSON body

// 4. Mount Stripe General Routes (Checkout)
app.use('/api/v1/stripe', stripeRoutes);

// 5. Mount Twitch Routes (Analytics)
app.use('/api/v1/twitch', twitchRoutes);

// 6. Mount Feedback Routes
app.use('/api/v1/feedback', feedbackRoutes);

// 7. Mount Main API Router (Auth, Profile, Generate, etc.)
// This handles everything else under /api/v1
app.use('/api/v1', apiRoutes);

app.use((req, res) => res.status(404).json({ error: 'Not found.' }));

// Express 5 sends every error thrown in a route here
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error.expose) return res.status(error.status).json({ error: error.message, code: error.code });
  console.error(`[StreamTitle.AI] ${req.method} ${req.path} failed:`, error.stack || error.message);
  res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
});

if (require.main === module) {
  app.listen(port, () => {
    console.log(`[StreamTitle.AI] Server running on http://localhost:${port}`);
  });
}

module.exports = app;
