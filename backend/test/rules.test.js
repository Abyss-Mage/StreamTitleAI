// Checks firestore.rules. Needs the Firestore emulator (FIRESTORE_EMULATOR_HOST), otherwise it is skipped.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const host = process.env.FIRESTORE_EMULATOR_HOST;
const project = 'demo-rules';
const documents = `http://${host}/v1/projects/${project}/databases/(default)/documents`;
const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
// The emulator accepts unsigned user tokens. "owner" skips the rules.
const tokenOf = (uid) => (uid === 'owner' ? 'owner' : `${part({ alg: 'none' })}.${part({ sub: uid, user_id: uid, iat: 0 })}.`);

const request = async (uid, method, url, body) => (await fetch(url, {
  method, headers: uid ? { Authorization: `Bearer ${tokenOf(uid)}` } : {}, body: body && JSON.stringify(body),
})).status;
const item = (uid) => ({ fields: { uid: { stringValue: uid } } });
const listOf = (uid) => ({ structuredQuery: {
  from: [{ collectionId: 'history' }],
  ...(uid && { where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: uid } } } }),
} });

test('firestore.rules', { skip: !host }, async (t) => {
  await request('owner', 'PUT', `http://${host}/emulator/v1/projects/${project}:securityRules`, {
    rules: { files: [{ name: 'firestore.rules', content: fs.readFileSync(path.join(__dirname, '../../firestore.rules'), 'utf8') }] },
  });
  await request('owner', 'PATCH', `${documents}/history/a1`, item('a'));

  await t.test('history: only your own', async () => {
    assert.equal(await request('a', 'GET', `${documents}/history/a1`), 200);
    assert.equal(await request('b', 'GET', `${documents}/history/a1`), 403);
    assert.equal(await request(null, 'GET', `${documents}/history/a1`), 403);
    assert.equal(await request('a', 'POST', `${documents}:runQuery`, listOf('a')), 200);
    assert.equal(await request('b', 'POST', `${documents}:runQuery`, listOf('a')), 403);
    assert.equal(await request('b', 'POST', `${documents}:runQuery`, listOf()), 403);
    assert.equal(await request('a', 'POST', `${documents}/history`, item('a')), 200);
    assert.equal(await request('b', 'POST', `${documents}/history`, item('a')), 403);
    assert.equal(await request('a', 'PATCH', `${documents}/history/a1`, item('b')), 403);
    assert.equal(await request('b', 'DELETE', `${documents}/history/a1`), 403);
    assert.equal(await request('a', 'DELETE', `${documents}/history/a1`), 200);
  });

  await t.test('plans, connected accounts and profiles are closed to browsers', async () => {
    for (const doc of ['users/a', 'connections/a/youtube/tokens', 'creatorProfiles/a/profiles/p', 'daily_trends/2026-01-01']) {
      assert.equal(await request('a', 'GET', `${documents}/${doc}`), 403, doc);
      assert.equal(await request('a', 'PATCH', `${documents}/${doc}`, { fields: { isPro: { booleanValue: true } } }), 403, doc);
    }
  });
});
