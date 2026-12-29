// backend/routes/youtube.js
const express = require('express');
const router = express.Router();
const { httpError } = require('../utils/httpError');
const { getAuthenticatedYouTubeClient, google, tokensRef } = require('../utils/youtube');
const twitch = require('../utils/twitch');

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

function youtubeError(error, action) {
  if (error.expose) return error;
  console.error(`[StreamTitle.AI] ${action} failed:`, error.message);
  return httpError(502, 'YouTube did not answer. Please try again later.');
}

// --- Channel Connection Endpoints ---
// GET /api/v1/youtube/connections
router.get('/connections', async (req, res) => {
  try {
    const uid = req.user.uid;
    
    // Check for YouTube connection
    const ytDoc = await tokensRef(uid).get();
    const ytChannelName = ytDoc.exists ? ytDoc.data().channelName : null;
    
    // Check for Twitch
    const twDoc = await twitch.tokensRef(uid).get();
    const twChannelName = twDoc.exists ? twDoc.data().channelName : null;

    res.json({
      youtube: {
        connected: ytDoc.exists,
        channelName: ytChannelName,
      },
      twitch: {
        connected: twDoc.exists,
        channelName: twChannelName,
      },
    });

  } catch (error) {
    console.error("Error fetching connections:", error);
    res.status(500).json({ error: 'Failed to fetch connection status.' });
  }
});

// --- YouTube Analytics (Totals) ---
// GET /api/v1/youtube/analytics
router.get('/analytics', async (req, res) => {
  try {
    const uid = req.user.uid;
    const oauth2Client = await getAuthenticatedYouTubeClient(uid);
    const analytics = google.youtubeAnalytics({ version: 'v2', auth: oauth2Client });
    
    // 1. Get Channel Basic Info
    const youtubeData = google.youtube({ version: 'v3', auth: oauth2Client });
    const channelRes = await youtubeData.channels.list({ part: 'snippet,statistics', mine: true });
    if (!channelRes.data.items?.length) throw httpError(404, 'This Google account has no YouTube channel.');
    
    const channel = channelRes.data.items[0];

    // 2. Get Detailed 30-Day Stats
    const endDate = daysAgo(0);
    const [report, yearReport] = await Promise.all([
      analytics.reports.query({
        ids: 'channel==MINE',
        startDate: daysAgo(30),
        endDate,
        // Added: estimatedMinutesWatched, averageViewDuration, likes, comments
        metrics: 'views,subscribersGained,subscribersLost,estimatedMinutesWatched,averageViewDuration,likes,comments',
      }),
      // YouTube's monetization threshold counts the last 12 months
      analytics.reports.query({ ids: 'channel==MINE', startDate: daysAgo(365), endDate, metrics: 'estimatedMinutesWatched' }),
    ]);

    const rows = report.data.rows?.[0] || [0,0,0,0,0,0,0];

    res.json({
      platform: 'youtube',
      channelTitle: channel.snippet.title,
      thumbnail: channel.snippet.thumbnails?.default?.url,
      stats: {
        views: rows[0],
        subsGained: rows[1],
        subsLost: rows[2],
        netSubs: rows[1] - rows[2],
        watchTimeHours: Math.round(rows[3] / 60), // Convert min to hours
        avgViewDuration: Math.round(rows[4]), // Seconds
        likes: rows[5],
        comments: rows[6],
        totalSubscribers: Number(channel.statistics?.subscriberCount) || 0,
        watchHours12Months: Math.round((yearReport.data.rows?.[0]?.[0] || 0) / 60)
      }
    });

  } catch (error) {
    throw youtubeError(error, 'YouTube analytics');
  }
});


// --- NEW: YouTube Analytics (Daily Growth) ---
// GET /api/v1/youtube/analytics/growth
router.get('/analytics/growth', async (req, res) => {
  try {
    const uid = req.user.uid;
    
    // 1. Get the authenticated client
    const oauth2Client = await getAuthenticatedYouTubeClient(uid);
    
    // 2. Call the YouTube Analytics API
    const analytics = google.youtubeAnalytics({ version: 'v2', auth: oauth2Client });
    
    const analyticsResponse = await analytics.reports.query({
      ids: 'channel==MINE',
      startDate: daysAgo(30), // Get data for the last 30 days
      endDate: daysAgo(0),
      metrics: 'subscribersGained,subscribersLost',
      dimensions: 'day', // This is the key change to get time-series data
      sort: 'day', // Sort by day
    });

    // 3. Format the data for recharts
    const growthData = (analyticsResponse.data.rows || []).map(row => {
      const [day, gained, lost] = row;
      const netChange = parseInt(gained) - parseInt(lost);
      
      // Format day from "YYYY-MM-DD" to "MM-DD" for cleaner chart labels
      const [, month, date] = day.split('-');
      const formattedDay = `${month}-${date}`;

      return {
        day: formattedDay,
        Gained: parseInt(gained),
        Lost: parseInt(lost),
        Net: netChange
      };
    });

    res.json({
      success: true,
      growthData: growthData,
    });

  } catch (error) {
    throw youtubeError(error, 'YouTube growth analytics');
  }
});


// --- Get YouTube Videos List ---
// GET /api/v1/youtube/videos
router.get('/videos', async (req, res) => {
  try {
    const uid = req.user.uid;
    const maxResults = 25; 

    // 1. Get the authenticated client
    const oauth2Client = await getAuthenticatedYouTubeClient(uid);
    const youtube = google.youtube({ version: 'v3', auth: oauth2Client });

    // 2. Find the user's "uploads" playlist ID
    const channelResponse = await youtube.channels.list({
      part: 'contentDetails',
      mine: true,
    });

    if (!channelResponse.data.items || channelResponse.data.items.length === 0) {
      throw httpError(404, 'This Google account has no YouTube channel.');
    }
    
    const uploadsPlaylistId = channelResponse.data.items[0].contentDetails.relatedPlaylists.uploads;

    // 3. Get the video IDs from the "uploads" playlist
    const playlistResponse = await youtube.playlistItems.list({
      part: 'contentDetails',
      playlistId: uploadsPlaylistId,
      maxResults: maxResults
    }).catch((error) => {
      if (error.response?.status === 404) return { data: { items: [] } }; // a channel without uploads has no such playlist
      throw error;
    });

    const videoIds = (playlistResponse.data.items || []).map(item => item.contentDetails.videoId);

    if (videoIds.length === 0) {
      return res.json({ success: true, videos: [] });
    }

    // 4. Get full video details
    const videosResponse = await youtube.videos.list({
      part: 'snippet,statistics,status',
      id: videoIds.join(','),
    });

    // 5. Send the list of video objects back
    res.json({
      success: true,
      videos: videosResponse.data.items,
    });

  } catch (error) {
    throw youtubeError(error, 'YouTube videos');
  }
});

module.exports = router;