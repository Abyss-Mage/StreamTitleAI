// backend/utils/profile.js
const { db } = require('../config/firebase');
const { httpError } = require('./httpError');

const EMPTY_PROFILE = { name: 'New Profile', tone: '', voiceGuidelines: '', bannedWords: [], defaultCTAs: [], logoUrl: '' };
const MAX_LENGTH = { name: 100, tone: 500, voiceGuidelines: 5000, logoUrl: 2000 };

const getProfilesCol = (uid) => db.collection('creatorProfiles').doc(uid).collection('profiles');

// Always under the caller's own uid, so an id belonging to someone else finds nothing.
function profileDoc(uid, id) {
  if (typeof id !== 'string' || !id || id.includes('/')) throw httpError(404, 'Profile not found.');
  return getProfilesCol(uid).doc(id);
}

// Profile text the AI prompts use. Without an id it is the user's first profile, as the screens promise.
async function getProfile(uid, profileId) {
  if (!profileId) {
    const first = await getProfilesCol(uid).limit(1).get();
    return first.empty ? {} : first.docs[0].data();
  }
  const doc = await profileDoc(uid, profileId).get();
  return doc.exists ? doc.data() : {};
}

// Keeps the known fields of a request body and rejects wrong types and oversized text.
function cleanProfile(body) {
  const clean = {};
  for (const [field, max] of Object.entries(MAX_LENGTH)) {
    if (body[field] === undefined) continue;
    if (typeof body[field] !== 'string' || body[field].length > max) {
      throw httpError(400, `"${field}" must be text of at most ${max} characters.`);
    }
    clean[field] = body[field].trim();
  }
  if (clean.name === '') throw httpError(400, 'The profile needs a name.');
  if (clean.logoUrl && !/^https?:\/\//i.test(clean.logoUrl)) throw httpError(400, 'The logo address must start with http:// or https://.');

  for (const field of ['bannedWords', 'defaultCTAs']) {
    if (body[field] === undefined) continue;
    const list = body[field];
    if (!Array.isArray(list) || list.length > 100 || list.some((item) => typeof item !== 'string' || item.length > 500)) {
      throw httpError(400, `"${field}" must be a list of at most 100 short lines.`);
    }
    clean[field] = list.map((item) => item.trim()).filter(Boolean);
  }
  return clean;
}

module.exports = { EMPTY_PROFILE, getProfilesCol, profileDoc, getProfile, cleanProfile };
