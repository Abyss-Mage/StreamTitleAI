// backend/utils/youtube.js
const { google } = require('googleapis');
const { db } = require('../config/firebase');
const { decrypt } = require('./crypto');
const { httpError } = require('./httpError');
const { CLIENT_URL } = require('../config/client');

const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET } = process.env;
const YOUTUBE_REDIRECT_URI = process.env.YOUTUBE_REDIRECT_URI || `${CLIENT_URL}/settings`;
const SCOPES = [
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

google.options({ timeout: 15000 });

const tokensRef = (uid) => db.collection('connections').doc(uid).collection('youtube').doc('tokens');

function newOAuthClient() {
  if (!YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET) throw httpError(503, 'YouTube is not configured on this server.');
  return new google.auth.OAuth2(YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, YOUTUBE_REDIRECT_URI);
}

// prompt=consent: without it Google sends the refresh token only the first time, and reconnecting fails.
const getYouTubeAuthUrl = (state) => newOAuthClient().generateAuthUrl({
  access_type: 'offline', prompt: 'consent select_account', scope: SCOPES, state,
});

// --- NEW V2: YouTube OAuth Client Helper ---
async function getAuthenticatedYouTubeClient(uid) {
  const oauth2Client = newOAuthClient();

  // 1. Get the user's stored refresh token
  const tokenDoc = await tokensRef(uid).get();
  if (!tokenDoc.exists) throw httpError(404, 'YouTube is not connected.', 'not_connected');
  const expired = () => httpError(409, 'Your YouTube connection has expired. Please connect it again in Settings.', 'reconnect');

  try {
    oauth2Client.setCredentials({ refresh_token: decrypt(tokenDoc.data().refreshToken) });
  } catch {
    throw expired();
  }

  // 2. Get a new access token
  try {
    const { token } = await oauth2Client.getAccessToken();
    oauth2Client.setCredentials({ access_token: token });
  } catch (error) {
    // Google's answer when the user removed our access, changed their password, or the token got too old
    if (error.response?.data?.error === 'invalid_grant') throw expired();
    throw error;
  }
  return oauth2Client;
}

const revokeYouTube = async (data) => newOAuthClient().revokeToken(decrypt(data.refreshToken));

module.exports = {
  google,
  tokensRef,
  newOAuthClient,
  getYouTubeAuthUrl,
  getAuthenticatedYouTubeClient,
  revokeYouTube,
};
