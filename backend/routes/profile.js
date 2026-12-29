// backend/routes/profile.js
const express = require('express');
const router = express.Router();
const { db } = require('../config/firebase');
const { httpError } = require('../utils/httpError');
const { getPlan, FREE_PROFILES } = require('../utils/plan');
const { EMPTY_PROFILE, getProfilesCol, profileDoc, cleanProfile } = require('../utils/profile');

// --- V3: Creator ProfileS API (Subcollection) ---

// GET /api/v1/profile
// Get ALL profiles for the logged-in user
router.get('/', async (req, res) => {
  const snapshot = await getProfilesCol(req.user.uid).get();
  res.json(snapshot.docs.map((doc) => ({ ...EMPTY_PROFILE, ...doc.data(), id: doc.id })));
});

// POST /api/v1/profile
// Create a NEW profile
router.post('/', async (req, res) => {
  const { uid } = req.user;
  const profileData = { ...EMPTY_PROFILE, ...cleanProfile(req.body) };
  const { isPro } = await getPlan(uid);
  const docRef = getProfilesCol(uid).doc();

  // Counting inside the transaction stops two quick clicks from both getting the last free place.
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(getProfilesCol(uid));
    if (!isPro && existing.size >= FREE_PROFILES) {
      throw httpError(402, `The free plan includes ${FREE_PROFILES} creator profile. Upgrade to Pro for more.`, 'upgrade');
    }
    tx.set(docRef, profileData);
  });

  res.json({ success: true, ...profileData, id: docRef.id });
});

// PUT /api/v1/profile/:id
// Update a SPECIFIC profile
router.put('/:id', async (req, res) => {
  const profileRef = profileDoc(req.user.uid, req.params.id);
  const profileData = cleanProfile(req.body);
  // set() would create a profile under any id and so pass the plan's limit
  if (!(await profileRef.get()).exists) throw httpError(404, 'Profile not found.');
  if (Object.keys(profileData).length) await profileRef.update(profileData);
  res.json({ success: true, ...profileData, id: req.params.id });
});

// DELETE /api/v1/profile/:id
// Delete a SPECIFIC profile
router.delete('/:id', async (req, res) => {
  await profileDoc(req.user.uid, req.params.id).delete();
  res.json({ success: true, message: 'Profile deleted.' });
});

module.exports = router;
