const express = require('express');
const router = express.Router();
const { verifyApiToken } = require('../middleware/auth');
const { httpError } = require('../utils/httpError');
const { getTwitchClient } = require('../utils/twitch');

// GET /api/v1/twitch/analytics
router.get('/analytics', verifyApiToken, async (req, res) => {
  const twitch = await getTwitchClient(req.user.uid);

  try {
    const [users, followers, streams] = await Promise.all([
      twitch.get('users', { id: twitch.channelId }),
      twitch.get('channels/followers', { broadcaster_id: twitch.channelId, first: 1 }),
      twitch.get('streams', { user_id: twitch.channelId }),
    ]);
    const user = users.data[0];
    if (!user) throw httpError(404, 'Twitch channel not found.');
    const stream = streams.data[0];

    res.json({
      platform: 'twitch',
      channelTitle: user.display_name,
      thumbnail: user.profile_image_url,
      stats: {
        followers: followers.total,
        isLive: Boolean(stream),
        currentViewers: stream ? stream.viewer_count : 0,
        broadcasterType: user.broadcaster_type || 'Streamer'
      }
    });
  } catch (error) {
    if (error.expose) throw error;
    console.error(`[Twitch API Error ${error.response?.status || ''}]:`, error.response?.data?.message || error.message);
    throw httpError(502, 'Twitch did not answer. Please try again later.');
  }
});

module.exports = router;
