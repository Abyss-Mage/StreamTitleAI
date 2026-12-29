// backend/utils/crypto.js
const crypto = require('crypto');

const ENCRYPTION_KEY = process.env.TOKEN_ENCRYPTION_KEY;
if (!ENCRYPTION_KEY || ENCRYPTION_KEY === 'a'.repeat(64)) {
  throw new Error('TOKEN_ENCRYPTION_KEY must be set to a private random value (try: openssl rand -hex 32). Keep the existing value if tokens are already stored.');
}

const digest = crypto.createHash('sha256').update(ENCRYPTION_KEY).digest();
// The first version cut the key to 32 base64 characters and used CBC, which does not detect tampering.
// Tokens stored that way are still readable, new ones are always written as v2.
const legacyKey = Buffer.from(digest.toString('base64').substring(0, 32));

// v2:<iv>:<auth tag>:<ciphertext>, all hex
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', digest, iv);
  const encrypted = Buffer.concat([cipher.update(text), cipher.final()]);
  return ['v2', iv.toString('hex'), cipher.getAuthTag().toString('hex'), encrypted.toString('hex')].join(':');
}

function decrypt(text) {
  const parts = text.split(':');
  let decipher;
  if (parts[0] === 'v2') {
    decipher = crypto.createDecipheriv('aes-256-gcm', digest, Buffer.from(parts[1], 'hex'), { authTagLength: 16 });
    decipher.setAuthTag(Buffer.from(parts[2], 'hex'));
  } else {
    decipher = crypto.createDecipheriv('aes-256-cbc', legacyKey, Buffer.from(parts[0], 'hex'));
  }
  return Buffer.concat([decipher.update(Buffer.from(parts.at(-1), 'hex')), decipher.final()]).toString();
}

module.exports = { encrypt, decrypt };
