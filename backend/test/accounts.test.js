const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');

const mails = [];
nodemailer.createTransport = () => ({ sendMail: async (mail) => mails.push(mail) });
const { db, axios, start, stop, newUser, call } = require('./setup');
const { encrypt, decrypt } = require('../utils/crypto');
const { google } = require('googleapis');

before(start);
after(stop);

const tokens = (uid, provider) => db.collection('connections').doc(uid).collection(provider).doc('tokens');
const startConnect = async (uid, provider) => new URL((await call('POST', `/auth/connect/${provider}/start`, { uid })).data.url);
const get = axios.get, post = axios.post;
const twitchDown = () => { axios.get = get; axios.post = post; };

// --- Encryption ---
test('encryption: new values every time, tampering is noticed, the old format still opens', () => {
  assert.notEqual(encrypt('secret'), encrypt('secret'));
  assert.equal(decrypt(encrypt('sécret')), 'sécret');
  const value = encrypt('secret');
  assert.throws(() => decrypt(value.slice(0, -1) + (value.endsWith('0') ? '1' : '0')));

  // Exactly what the first version of utils/crypto.js wrote
  const key = crypto.createHash('sha256').update(process.env.TOKEN_ENCRYPTION_KEY).digest('base64').substring(0, 32);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(key), iv);
  const old = `${iv.toString('hex')}:${Buffer.concat([cipher.update('old token'), cipher.final()]).toString('hex')}`;
  assert.equal(decrypt(old), 'old token');
});

test('the server refuses to start with missing or published secrets', () => {
  const load = (file, env) => spawnSync(process.execPath, ['-e', `require('${require.resolve(file)}')`], { env: { PATH: process.env.PATH, ...env } }).status;
  assert.notEqual(load('../middleware/auth', {}), 0);
  assert.notEqual(load('../middleware/auth', { JWT_SECRET: 'DEFAULT_SUPER_SECRET_KEY_REPLACE_ME' }), 0);
  assert.equal(load('../middleware/auth', { JWT_SECRET: 'x'.repeat(32) }), 0);
  assert.notEqual(load('../utils/crypto', {}), 0);
  assert.equal(load('../utils/crypto', { TOKEN_ENCRYPTION_KEY: 'kept from before' }), 0);
});

// --- Sign-in ---
test('sign-in: exchange, expiry and forged tokens', async () => {
  const { data } = await call('POST', '/auth/exchange', { body: { token: 'good:u1' } });
  const decoded = jwt.decode(data.apiToken);
  assert.equal(decoded.uid, 'u1');
  assert.equal(decoded.exp - decoded.iat, 3600);
  assert.equal((await call('POST', '/auth/exchange', { body: { token: 'bad' } })).status, 401);
  assert.equal((await call('POST', '/auth/exchange', { body: { token: 'offline' } })).status, 503); // keeps the user signed in
  assert.equal((await call('POST', '/auth/exchange')).status, 400);

  const as = (token) => call('GET', '/profile', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal((await call('GET', '/profile')).status, 401);
  assert.equal((await as(jwt.sign({ uid: 'u1' }, process.env.JWT_SECRET, { expiresIn: -1 }))).status, 401);
  assert.equal((await as(jwt.sign({ uid: 'u1' }, 'DEFAULT_SUPER_SECRET_KEY_REPLACE_ME'))).status, 401);
  assert.equal((await as(jwt.sign({ uid: 'u1' }, null, { algorithm: 'none' }))).status, 401);
});

test('only the app\'s own origin is allowed by CORS, broken JSON gets a clean answer', async () => {
  const response = await call('GET', '/profile', { headers: { Origin: 'https://evil.example' } });
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost');
  const broken = await call('POST', '/auth/exchange', { raw: '{' });
  assert.equal(broken.status, 400);
  assert.equal(typeof broken.data.error, 'string');
});

// --- Ownership ---
test('profiles: one per free user even at once, private to their owner', async () => {
  const owner = newUser(), other = newUser();
  const created = await Promise.all([1, 2, 3].map((n) => call('POST', '/profile', { uid: owner, body: { name: `P${n}` } })));
  assert.deepEqual(created.map((r) => r.status).sort(), [200, 402, 402]);
  const { id } = created.find((r) => r.status === 200).data;

  assert.deepEqual((await call('GET', '/profile', { uid: other })).data, []);
  assert.equal((await call('PUT', `/profile/${id}`, { uid: other, body: { name: 'Stolen' } })).status, 404);
  await call('DELETE', `/profile/${id}`, { uid: other });
  assert.equal((await call('GET', '/profile', { uid: owner })).data.length, 1);

  await db.collection('users').doc(owner).set({ isPro: true });
  assert.equal((await call('POST', '/profile', { uid: owner, body: { name: 'Second' } })).status, 200);
});

test('profiles: only known fields of the right type are stored', async () => {
  const uid = newUser();
  const { id } = (await call('POST', '/profile', { uid, body: { name: 'Main', isPro: true } })).data;
  const saved = await call('PUT', `/profile/${id}`, { uid, body: { tone: 'Funny', bannedWords: ['a', ' ', 'b '], extra: 1 } });
  assert.deepEqual(saved.data, { success: true, tone: 'Funny', bannedWords: ['a', 'b'], id });
  const [profile] = (await call('GET', '/profile', { uid })).data;
  assert.deepEqual(profile, { id, name: 'Main', tone: 'Funny', voiceGuidelines: '', bannedWords: ['a', 'b'], defaultCTAs: [], logoUrl: '' });

  for (const body of [{ name: '' }, { name: 5 }, { bannedWords: 'x' }, { bannedWords: [{}] }, { tone: 'x'.repeat(501) }, { logoUrl: 'javascript:alert(1)' }]) {
    assert.equal((await call('PUT', `/profile/${id}`, { uid, body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call('PUT', '/profile/a%2Fb%2Fc', { uid, body: { name: 'x' } })).status, 404);
});

// --- OAuth ---
test('a connection can only be finished by the user and platform it was started for', async () => {
  const uid = newUser(), attacker = newUser();
  const url = await startConnect(attacker, 'twitch');
  assert.equal(url.origin, 'https://id.twitch.tv');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost/settings');
  const state = url.searchParams.get('state');

  const finish = (provider, body) => call('POST', `/auth/connect/${provider}`, { uid, body: { code: 'c', ...body } });
  assert.equal((await finish('twitch', { state })).status, 400);
  assert.equal((await finish('twitch', { state: 'twitch_connect' })).status, 400);
  assert.equal((await finish('twitch', {})).status, 400);
  const own = (await startConnect(uid, 'youtube')).searchParams.get('state');
  assert.equal((await finish('twitch', { state: own })).status, 400);
  assert.equal((await tokens(uid, 'twitch').get()).exists, false);
  // The state is visible in URLs, so it must not work as a login
  assert.equal((await call('GET', '/profile', { headers: { Authorization: `Bearer ${own.split(':')[1]}` } })).status, 401);
  assert.equal((await call('POST', '/auth/connect/constructor/start', { uid })).status, 404);
});

test('Twitch: connect, refresh an expired token, disconnect', async () => {
  const uid = newUser();
  let valid = 'access-1', revoked;
  axios.post = async (url, body) => {
    if (url.endsWith('/revoke')) { revoked = body.get('token'); return { data: {} }; }
    assert.equal(body.get('client_secret'), 'tw-secret');
    if (body.get('grant_type') === 'refresh_token') {
      assert.equal(body.get('refresh_token'), 'refresh-1');
      valid = 'access-2';
      return { data: { access_token: 'access-2', refresh_token: 'refresh-2' } };
    }
    return { data: { access_token: 'access-1', refresh_token: 'refresh-1' } };
  };
  axios.get = async (url, { headers }) => {
    if (headers.Authorization !== `Bearer ${valid}`) throw Object.assign(new Error('401'), { response: { status: 401 } });
    if (url.endsWith('/users')) return { data: { data: [{ id: '7', display_name: 'Streamer', profile_image_url: 'p' }] } };
    return { data: url.endsWith('/followers') ? { total: 12 } : { data: [] } };
  };

  const state = (await startConnect(uid, 'twitch')).searchParams.get('state');
  assert.equal((await call('POST', '/auth/connect/twitch', { uid, body: { code: 'c', state } })).data.channelName, 'Streamer');
  const stored = (await tokens(uid, 'twitch').get()).data();
  assert.ok(!JSON.stringify(stored).includes('access-1') && decrypt(stored.refreshToken) === 'refresh-1');

  valid = 'none'; // four hours later
  const stats = await call('GET', '/twitch/analytics', { uid });
  assert.equal(stats.data.stats.followers, 12);
  assert.equal(decrypt((await tokens(uid, 'twitch').get()).data().refreshToken), 'refresh-2');
  assert.equal((await tokens(uid, 'twitch').get()).data().channelName, 'Streamer');

  assert.equal((await call('GET', '/twitch/analytics', { uid: newUser() })).status, 404);
  assert.equal((await call('DELETE', '/auth/connect/twitch', { uid })).status, 200);
  assert.equal(revoked, 'access-2');
  assert.equal((await call('GET', '/youtube/connections', { uid })).data.twitch.connected, false);
  twitchDown();
});

test('Twitch: a withdrawn permission asks the user to reconnect', async () => {
  const uid = newUser();
  await tokens(uid, 'twitch').set({ channelId: '7', channelName: 'S', accessToken: encrypt('a'), refreshToken: encrypt('r') });
  axios.get = async () => { throw Object.assign(new Error('401'), { response: { status: 401 } }); };
  axios.post = async () => { throw Object.assign(new Error('400'), { response: { status: 400 } }); };
  const { status, data } = await call('GET', '/twitch/analytics', { uid });
  assert.deepEqual([status, data.code], [409, 'reconnect']);

  await tokens(uid, 'twitch').set({ channelId: '7', channelName: 'S', accessToken: 'zz', refreshToken: 'zz' });
  assert.equal((await call('GET', '/twitch/analytics', { uid })).status, 409);
  // Disconnecting works even when Twitch does not answer
  assert.equal((await call('DELETE', '/auth/connect/twitch', { uid })).status, 200);
  assert.equal((await tokens(uid, 'twitch').get()).exists, false);
  twitchDown();
});

test('YouTube: consent address, account without a channel, connect, expired access', async () => {
  const uid = newUser();
  const url = await startConnect(uid, 'youtube');
  assert.equal(url.searchParams.get('access_type'), 'offline');
  assert.match(url.searchParams.get('prompt'), /consent/);
  assert.equal(url.searchParams.get('redirect_uri'), 'http://localhost/settings');
  const state = url.searchParams.get('state');

  const oauth = google.auth.OAuth2.prototype;
  oauth.getToken = async () => ({ tokens: { access_token: 'ya', refresh_token: 'yr' } });
  let items;
  google.youtube = () => ({ channels: { list: async () => ({ data: { items } }) } });
  const finish = () => call('POST', '/auth/connect/youtube', { uid, body: { code: 'c', state } });
  assert.equal((await finish()).status, 400);
  items = [{ id: 'UC1', snippet: { title: 'My channel' } }];
  assert.equal((await finish()).data.channelName, 'My channel');
  assert.equal((await call('GET', '/youtube/connections', { uid })).data.youtube.channelName, 'My channel');

  oauth.getAccessToken = async () => ({ token: 'fresh' });
  google.youtubeAnalytics = () => ({ reports: { query: async () => ({ data: {} }) } }); // a new channel has no rows
  assert.deepEqual((await call('GET', '/youtube/analytics/growth', { uid })).data.growthData, []);
  items = [{ snippet: { title: 'My channel' }, statistics: { subscriberCount: '250' } }];
  const { stats } = (await call('GET', '/youtube/analytics', { uid })).data;
  assert.deepEqual([stats.totalSubscribers, stats.watchHours12Months, stats.netSubs], [250, 0, 0]);

  oauth.getAccessToken = async () => { throw Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant' } } }); };
  assert.equal((await call('GET', '/youtube/videos', { uid })).status, 409);
  assert.equal((await call('GET', '/youtube/videos', { uid: newUser() })).data.code, 'not_connected');

  let revoked;
  oauth.revokeToken = async (token) => { revoked = token; };
  await call('DELETE', '/auth/connect/youtube', { uid });
  assert.equal(revoked, 'yr');

  await tokens(uid, 'youtube').set({ channelName: 'Unreadable', refreshToken: 'zz' });
  assert.equal((await call('GET', '/youtube/videos', { uid })).data.code, 'reconnect');
  assert.equal((await call('DELETE', '/auth/connect/youtube', { uid })).status, 200);
});

// --- Feedback ---
test('feedback is sent as plain text, checked and limited', async () => {
  const uid = newUser();
  const send = (body) => call('POST', '/feedback', { uid, body });
  assert.equal((await send({ type: 'General', message: '<img src=x>' })).status, 200);
  assert.equal(mails[0].html, undefined);
  assert.equal(mails[0].to, 'owner@example.com');
  assert.equal((await send({ type: 'Hi\r\nBcc: x@example.com', message: 'x' })).status, 400);
  assert.equal((await send({ type: 'General', message: ' ' })).status, 400);
  assert.equal((await send({ type: 'General', message: 'x'.repeat(5001) })).status, 400);
  await send({ type: 'General', message: 'x' });
  assert.equal((await send({ type: 'General', message: 'x' })).status, 429);
});
