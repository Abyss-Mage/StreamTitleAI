// Starts the real app with made-up settings and a fake database. No test reaches a live service.
// With FIRESTORE_EMULATOR_HOST set, the same tests run against the Firestore emulator instead of the fake.
const path = require('node:path');
const http = require('node:http');

Object.assign(process.env, {
  JWT_SECRET: 'test-only-jwt-secret-0123456789-abcdef',
  TOKEN_ENCRYPTION_KEY: 'test-only-encryption-key',
  OPENROUTER_API_KEY: 'test',
  CLIENT_URL: 'http://localhost:80',
  STRIPE_SECRET_KEY: 'sk_test_fake',
  STRIPE_WEBHOOK_SECRET: 'whsec_test',
  STRIPE_PRICE_ID: 'price_pro',
  BETA_ACCESS_CODE: 'private-code',
  YOUTUBE_CLIENT_ID: 'yt-id',
  YOUTUBE_CLIENT_SECRET: 'yt-secret',
  TWITCH_CLIENT_ID: 'tw-id',
  TWITCH_CLIENT_SECRET: 'tw-secret',
  EMAIL_USER: 'owner@example.com',
  EMAIL_PASS: 'test',
  // Empty rather than unset, so a developer's own .env cannot fill them in
  CURSEFORGE_API_KEY: '', FEEDBACK_TO: '', YOUTUBE_REDIRECT_URI: '', TWITCH_REDIRECT_URI: '', TRUST_PROXY: '',
});

const { FieldValue } = require('firebase-admin/firestore');
const auth = {
  verifyIdToken: async (token) => {
    if (token.startsWith('good:')) return { uid: token.slice(5), email: 'a@example.com' };
    throw new Error(token === 'offline' ? 'Error while making request: getaddrinfo' : 'Firebase ID token has invalid signature.');
  },
};
let db;
if (process.env.FIRESTORE_EMULATOR_HOST) {
  require('firebase-admin/app').initializeApp({ projectId: 'demo-streamtitle' });
  db = require('firebase-admin/firestore').getFirestore();
} else {
  db = require('./fakeFirestore').fakeFirestore();
}
const firebasePath = path.resolve(__dirname, '../config/firebase.js');
require.cache[firebasePath] = { id: firebasePath, filename: firebasePath, loaded: true, exports: { db, auth, FieldValue } };

// Any request that a test did not fake fails instead of leaving the machine.
const axios = require('axios');
const refuse = async (url) => { throw new Error(`Unexpected request to ${url}`); };
axios.get = refuse;
axios.post = refuse;

const jwt = require('jsonwebtoken');
const app = require('../index');
const { openai } = require('../config/ai');
const { stripe } = require('../config/stripe');

let server;
const start = () => new Promise((resolve) => { server = http.createServer(app).listen(0, '127.0.0.1', resolve); });
const stop = () => { server.closeAllConnections(); server.close(); if (process.env.FIRESTORE_EMULATOR_HOST) return db.terminate(); };

let users = 0;
const newUser = () => `user-${process.pid}-${++users}`; // a fresh one per test also means fresh rate limits
const apiToken = (uid) => jwt.sign({ uid, email: `${uid}@example.com` }, process.env.JWT_SECRET, { expiresIn: '1h' });

async function call(method, url, { uid, body, headers, raw } = {}) {
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1${url}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(uid && { Authorization: `Bearer ${apiToken(uid)}` }), ...headers },
    body: raw ?? (body && JSON.stringify(body)),
  });
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* plain text */ }
  return { status: response.status, data, headers: response.headers };
}

// Replaces the AI service. answer(request) returns the reply text.
const requests = [];
function fakeAI(answer) {
  requests.length = 0;
  openai.chat.completions.create = async (request) => {
    requests.push(request);
    return { choices: [{ message: { content: await answer(request) } }] };
  };
  return requests;
}

module.exports = { db, axios, stripe, start, stop, newUser, apiToken, call, fakeAI };
