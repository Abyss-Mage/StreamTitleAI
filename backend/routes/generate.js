// backend/routes/generate.js
const express = require('express');
const router = express.Router();
const { askAI, askForJson, SHAPES, systemPrompt, expanderSystemPrompt } = require('../config/ai');
const { httpError } = require('../utils/httpError');
const { findGameFacts } = require('../utils/games');
const { metered } = require('../utils/plan');
const { getProfile } = require('../utils/profile');

const PREFERENCES = {
  platform: ['YouTube', 'Twitch', 'Kick'],
  language: ['English', 'Spanish', 'French', 'German'],
  descriptionLength: ['Medium', 'Short', 'Long'],
};

router.post('/', metered(async (req, res) => {
  const { gameName, profileId, model } = req.body;
  if (typeof gameName !== 'string' || !gameName.trim() || gameName.length > 200) {
    throw httpError(400, 'Please enter a game name of at most 200 characters.');
  }
  const preferences = {};
  for (const [name, allowed] of Object.entries(PREFERENCES)) {
    preferences[name] = req.body[name] ?? allowed[0];
    if (!allowed.includes(preferences[name])) throw httpError(400, `Unknown ${name}.`);
  }

  const creatorProfile = await getProfile(req.user.uid, profileId);

  // Name Expansion: a nicety, so any failure falls back to what the user typed
  let officialGameName = gameName.trim();
  try {
    const expanded = await askAI({
      prompt: expanderSystemPrompt, messages: [{ role: 'user', content: officialGameName }], model, maxTokens: 100, timeout: 10000,
    });
    if (expanded.length < 50 && !expanded.includes('\n')) officialGameName = expanded;
  } catch (error) {
    if (error.status === 400) throw error; // unknown model
  }

  const result = await askForJson({
    prompt: systemPrompt,
    shape: SHAPES.generate,
    input: { facts: await findGameFacts(officialGameName), preferences, creatorProfile },
    model,
    maxTokens: 8192,
    temperature: 0.8,
  });
  res.json({ ...result, preferences: { ...preferences, originalQuery: gameName } });
}));

module.exports = router;
