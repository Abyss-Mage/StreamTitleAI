// backend/utils/oauthState.js
// Ties a "connect account" round trip to the user who started it, so nobody can be tricked into
// linking someone else's channel. Format: <provider>:<signed token>
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../middleware/auth');
const { httpError } = require('./httpError');

// A separate key: the state travels in URLs and must never work as an API token.
const STATE_SECRET = `${JWT_SECRET}:oauth-state`;

function createState(provider, uid) {
  return `${provider}:${jwt.sign({ provider, uid }, STATE_SECRET, { expiresIn: '10m' })}`;
}

function checkState(state, provider, uid) {
  try {
    const decoded = jwt.verify(String(state).split(':')[1], STATE_SECRET, { algorithms: ['HS256'] });
    if (decoded.uid === uid && decoded.provider === provider) return;
  } catch { /* reported below */ }
  throw httpError(400, 'This connection request is invalid or has expired. Please try connecting again.');
}

module.exports = { createState, checkState };
