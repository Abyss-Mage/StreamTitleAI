const axios = require('axios');
const { db, FieldValue } = require('../config/firebase');
const { encrypt, decrypt } = require('./crypto');
const { httpError } = require('./httpError');
const { CLIENT_URL } = require('../config/client');

const TWITCH_CLIENT_ID = process.env.TWITCH_CLIENT_ID;
const TWITCH_CLIENT_SECRET = process.env.TWITCH_CLIENT_SECRET;
const TWITCH_REDIRECT_URI = process.env.TWITCH_REDIRECT_URI || `${CLIENT_URL}/settings`;
const TIMEOUT = 10000;

const tokensRef = (uid) => db.collection('connections').doc(uid).collection('twitch').doc('tokens');

function requireTwitchConfig() {
  if (!TWITCH_CLIENT_ID || !TWITCH_CLIENT_SECRET) throw httpError(503, 'Twitch is not configured on this server.');
}

function getTwitchAuthUrl(state) {
  requireTwitchConfig();
  const params = new URLSearchParams({
    client_id: TWITCH_CLIENT_ID,
    redirect_uri: TWITCH_REDIRECT_URI,
    response_type: 'code',
    scope: 'user:read:email channel:read:subscriptions',
    force_verify: 'true', // lets the user pick another account after disconnecting
    state,
  });
  return `https://id.twitch.tv/oauth2/authorize?${params}`;
}

// The secret goes in the body: query strings end up in logs.
async function requestTokens(fields) {
  requireTwitchConfig();
  const { data } = await axios.post('https://id.twitch.tv/oauth2/token', new URLSearchParams({
    client_id: TWITCH_CLIENT_ID,
    client_secret: TWITCH_CLIENT_SECRET,
    ...fields,
  }), { timeout: TIMEOUT });
  return data; // { access_token, refresh_token, expires_in, ... }
}

// Helper to exchange code for tokens
async function getTwitchTokens(code) {
  try {
    return await requestTokens({ code, grant_type: 'authorization_code', redirect_uri: TWITCH_REDIRECT_URI });
  } catch (error) {
    if (error.expose) throw error;
    console.error('Twitch Token Exchange Error:', error.response?.data?.message || error.message);
    throw httpError(502, 'Twitch did not accept the connection. Please try again.');
  }
}

const helix = (accessToken, path, params) => axios.get(`https://api.twitch.tv/helix/${path}`, {
  headers: { 'Client-ID': TWITCH_CLIENT_ID, 'Authorization': `Bearer ${accessToken}` },
  params,
  timeout: TIMEOUT,
});

// Helper to get User Info (Channel Name, ID)
async function getTwitchUser(accessToken) {
  try {
    return (await helix(accessToken, 'users')).data.data[0]; // Returns the first user object
  } catch (error) {
    console.error('Twitch User Fetch Error:', error.response?.data?.message || error.message);
    throw httpError(502, 'Could not read your Twitch channel. Please try again.');
  }
}

async function saveTwitchTokens(uid, tokens, channel) {
  const fields = {
    accessToken: encrypt(tokens.access_token),
    refreshToken: encrypt(tokens.refresh_token),
    updatedAt: FieldValue.serverTimestamp(),
  };
  // A refresh uses update(), so it cannot bring back a connection the user has just removed.
  if (channel) await tokensRef(uid).set({ ...fields, channelId: channel.id, channelName: channel.display_name });
  else await tokensRef(uid).update(fields);
}

// Returns { channelId, get(path, params) } for the user's connection. Twitch access tokens last about
// four hours, so a refused one is refreshed once and saved.
async function getTwitchClient(uid) {
  requireTwitchConfig();
  const doc = await tokensRef(uid).get();
  if (!doc.exists) throw httpError(404, 'Twitch is not connected.', 'not_connected');
  const expired = () => httpError(409, 'Your Twitch connection has expired. Please connect it again in Settings.', 'reconnect');

  const data = doc.data();
  let accessToken, refreshToken;
  try {
    accessToken = decrypt(data.accessToken);
    refreshToken = decrypt(data.refreshToken);
  } catch {
    throw expired();
  }

  let refreshing;
  const refresh = async () => {
    try {
      const tokens = await requestTokens({ grant_type: 'refresh_token', refresh_token: refreshToken });
      accessToken = tokens.access_token;
      await saveTwitchTokens(uid, { refresh_token: refreshToken, ...tokens });
    } catch (error) {
      if ([400, 401].includes(error.response?.status)) throw expired();
      throw error;
    }
  };

  return {
    channelId: data.channelId,
    get: async (path, params) => {
      try {
        return (await helix(accessToken, path, params)).data;
      } catch (error) {
        if (error.response?.status !== 401) throw error;
        await (refreshing ??= refresh());
        return (await helix(accessToken, path, params)).data;
      }
    },
  };
}

async function revokeTwitch(data) {
  await axios.post('https://id.twitch.tv/oauth2/revoke', new URLSearchParams({
    client_id: TWITCH_CLIENT_ID,
    token: decrypt(data.accessToken),
  }), { timeout: TIMEOUT });
}

module.exports = {
  tokensRef,
  getTwitchAuthUrl,
  getTwitchTokens,
  getTwitchUser,
  getTwitchClient,
  saveTwitchTokens,
  revokeTwitch,
};
