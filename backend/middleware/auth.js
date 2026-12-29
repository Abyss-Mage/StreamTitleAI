// backend/middleware/auth.js
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || '';
// Values that were published in this repository, so anyone could sign tokens with them.
const PUBLIC_SECRETS = ['DEFAULT_SUPER_SECRET_KEY_REPLACE_ME', 'your_super_strong_jwt_secret_key'];

if (JWT_SECRET.length < 32 || PUBLIC_SECRETS.includes(JWT_SECRET)) {
  throw new Error('JWT_SECRET must be set to a private random value of at least 32 characters (try: openssl rand -hex 32).');
}

// --- V2: API JWT Verification Middleware ---
function verifyApiToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Please sign in.' });
  }
  try {
    const decoded = jwt.verify(authHeader.slice('Bearer '.length), JWT_SECRET, { algorithms: ['HS256'] });
    if (!decoded.uid) throw new Error('No uid in token');
    req.user = decoded; // Attach user info (uid, email) to the request object
    next();
  } catch (error) {
    return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
  }
}

module.exports = {
  verifyApiToken,
  JWT_SECRET
};
