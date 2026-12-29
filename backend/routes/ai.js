// backend/routes/ai.js
const express = require('express');
const { db } = require('../config/firebase');
const {
  askAI,
  askForJson,
  SHAPES,
  optimizePrompt,
  outliersPrompt,
  keywordsPrompt,
  competitorPrompt,
  coachPrompt,
  dailyIdeaPrompt
} = require('../config/ai');
const { httpError } = require('../utils/httpError');
const { metered, requirePro } = require('../utils/plan');
const { getProfile } = require('../utils/profile');
const aiRouter = express.Router();

function readTopic(body) {
  if (typeof body.topic !== 'string' || !body.topic.trim() || body.topic.length > 200) {
    throw httpError(400, 'Please enter a topic of at most 200 characters.');
  }
  return body.topic.trim();
}

// Optimize
aiRouter.post('/optimize', metered(async (req, res) => {
  const { videoDetails, profileId, model } = req.body;
  const { title, description = '', tags = [] } = videoDetails?.snippet || {};
  if (typeof title !== 'string' || !title) throw httpError(400, 'Please choose a video.');

  const creatorProfile = await getProfile(req.user.uid, profileId);
  res.json(await askForJson({
    prompt: optimizePrompt,
    shape: SHAPES.optimize,
    input: { video: { title, description, tags, statistics: videoDetails.statistics }, creatorProfile },
    model,
    maxTokens: 8192,
  }));
}));

// Discover: Outliers
aiRouter.post('/discover/outliers', metered(async (req, res) => {
  const { profileId, model } = req.body;
  const topic = readTopic(req.body);
  const creatorProfile = await getProfile(req.user.uid, profileId);
  res.json(await askForJson({ prompt: outliersPrompt, shape: SHAPES.outliers, input: { topic, creatorProfile }, model }));
}));

// Discover: Keywords
aiRouter.post('/discover/keywords', metered(async (req, res) => {
  const { profileId, model } = req.body;
  const topic = readTopic(req.body);
  const creatorProfile = await getProfile(req.user.uid, profileId);
  res.json(await askForJson({ prompt: keywordsPrompt, shape: SHAPES.keywords, input: { topic, creatorProfile }, model }));
}));

// Discover: Competitor (Pro)
aiRouter.post('/discover/competitor', requirePro, async (req, res) => {
  const { profileId, model } = req.body;
  const competitorTopic = readTopic(req.body);
  const creatorProfile = await getProfile(req.user.uid, profileId);
  res.json(await askForJson({ prompt: competitorPrompt, shape: SHAPES.competitor, input: { competitorTopic, creatorProfile }, model }));
});

// Coach (Pro)
aiRouter.post('/coach', requirePro, async (req, res) => {
  const { messages, profileId, model } = req.body;
  if (!Array.isArray(messages) || !messages.length || messages.some((m) => typeof m?.text !== 'string' || m.text.length > 20000)) {
    throw httpError(400, 'Please write a message.');
  }
  const creatorProfile = await getProfile(req.user.uid, profileId);

  const reply = await askAI({
    prompt: coachPrompt,
    messages: [
      { role: 'user', content: `creatorProfile: ${JSON.stringify(creatorProfile)}` },
      ...messages.slice(-20).map((m) => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text })),
    ],
    model,
  });
  res.json({ reply });
});

// Daily Idea (one per day for everybody, stored after the first request)
let pendingIdea = null;

async function createDailyIdea(docRef, date) {
  console.log(`[StreamTitle.AI] Generating new daily idea for ${date}...`);
  const idea = await askForJson({
    prompt: dailyIdeaPrompt,
    shape: SHAPES.dailyIdea,
    input: { request: "Generate today's trend.", date },
    model: 'google/gemini-2.0-flash-exp:free' // Use a fast, free model for this background task
  });
  await docRef.set({ ...idea, date, generatedAt: new Date().toISOString() });
  return idea;
}

aiRouter.get('/daily-idea', async (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const docRef = db.collection('daily_trends').doc(today);
  const doc = await docRef.get();
  if (doc.exists) return res.json(doc.data());

  // Requests that arrive together wait for the same answer
  pendingIdea ??= createDailyIdea(docRef, today).finally(() => { pendingIdea = null; });
  res.json(await pendingIdea);
});

module.exports = aiRouter;
