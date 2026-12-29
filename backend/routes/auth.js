// backend/routes/auth.js
const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const { auth, FieldValue } = require('../config/firebase');
const { JWT_SECRET, verifyApiToken } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { encrypt } = require('../utils/crypto');
const { httpError } = require('../utils/httpError');
const { createState, checkState } = require('../utils/oauthState');
const youtube = require('../utils/youtube');
const twitch = require('../utils/twitch');

const PROVIDERS = {
  youtube: { authUrl: youtube.getYouTubeAuthUrl, tokensRef: youtube.tokensRef, revoke: youtube.revokeYouTube },
  twitch: { authUrl: twitch.getTwitchAuthUrl, tokensRef: twitch.tokensRef, revoke: twitch.revokeTwitch },
};

function getProvider(name) {
  if (!Object.hasOwn(PROVIDERS, name)) throw httpError(404, 'Unknown platform.');
  return PROVIDERS[name];
}

function readCode(req, provider) {
  const { code, state } = req.body;
  if (typeof code !== 'string' || !code) throw httpError(400, 'No authorization code provided.');
  checkState(state, provider, req.user.uid);
  return code;
}

// --- V2: Auth Exchange Endpoint ---
// POST /api/v1/auth/exchange
router.post('/exchange', rateLimit({ windowMs: 60_000, max: 120 }), async (req, res) => {
  const idToken = req.body.token;
  if (typeof idToken !== 'string' || !idToken) throw httpError(400, 'Firebase token is required');

  let decodedToken;
  try {
    decodedToken = await auth.verifyIdToken(idToken);
  } catch (error) {
    console.error('Error during token exchange:', error.message);
    // Firebase names the "Firebase ID token" when the token is wrong. Anything else, such as not reaching
    // Google for its public keys, uses the same error code but is no reason to sign the user out.
    if (!error.message.includes('Firebase ID token')) {
      throw httpError(503, 'Sign-in is not available right now. Please try again.');
    }
    throw httpError(401, 'Authentication failed.');
  }
  const { uid, email } = decodedToken;
  res.json({ apiToken: jwt.sign({ uid, email }, JWT_SECRET, { expiresIn: '1h' }) });
});

router.use('/connect', verifyApiToken, rateLimit({ windowMs: 60_000, max: 20 }));

// POST /api/v1/auth/connect/:provider/start
// Returns the address of the Google or Twitch consent page
router.post('/connect/:provider/start', (req, res) => {
  const { provider } = req.params;
  res.json({ url: getProvider(provider).authUrl(createState(provider, req.user.uid)) });
});

// POST /api/v1/auth/connect/youtube
router.post('/connect/youtube', async (req, res) => {
  const { uid } = req.user;
  const code = readCode(req, 'youtube');
  const oauth2Client = youtube.newOAuthClient();

  let tokens, channel;
  try {
    // 1. Exchange the code for tokens
    ({ tokens } = await oauth2Client.getToken(code));
    // 2. Get Channel Info
    oauth2Client.setCredentials(tokens);
    const channels = await youtube.google.youtube({ version: 'v3', auth: oauth2Client }).channels.list({ part: 'snippet', mine: true });
    channel = channels.data.items?.[0];
  } catch (error) {
    console.error('[StreamTitle.AI] Error connecting YouTube:', error.message);
    throw httpError(502, 'Google did not accept the connection. Please try again and allow all requested access.');
  }
  if (!tokens.access_token || !tokens.refresh_token) {
    throw httpError(400, 'Google did not grant offline access. Please try connecting again.');
  }
  if (!channel) throw httpError(400, 'This Google account has no YouTube channel.');

  // 3. Encrypt and Save Tokens
  await youtube.tokensRef(uid).set({
    channelId: channel.id,
    channelName: channel.snippet.title,
    scope: tokens.scope || '',
    accessToken: encrypt(tokens.access_token), // <-- Encrypted
    refreshToken: encrypt(tokens.refresh_token), // <-- Encrypted
    updatedAt: FieldValue.serverTimestamp(),
  });
  res.json({ success: true, channelName: channel.snippet.title });
});

// POST /api/v1/auth/connect/twitch
router.post('/connect/twitch', async (req, res) => {
  const tokens = await twitch.getTwitchTokens(readCode(req, 'twitch'));
  const channel = await twitch.getTwitchUser(tokens.access_token);
  await twitch.saveTwitchTokens(req.user.uid, tokens, channel);
  res.json({ success: true, channelName: channel.display_name });
});

// DELETE /api/v1/auth/connect/:provider
router.delete('/connect/:provider', async (req, res) => {
  const { tokensRef, revoke } = getProvider(req.params.provider);
  const ref = tokensRef(req.user.uid);
  const doc = await ref.get();
  await ref.delete();
  if (doc.exists) {
    // Our copy is gone either way; this also withdraws the permission at Google or Twitch.
    await revoke(doc.data()).catch((error) => console.error(`Could not revoke ${req.params.provider} access:`, error.message));
  }
  res.json({ success: true });
});

module.exports = router;
