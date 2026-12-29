const express = require('express');
const router = express.Router();
const nodemailer = require('nodemailer');
const { verifyApiToken } = require('../middleware/auth');
const { rateLimit } = require('../middleware/rateLimit');
const { httpError } = require('../utils/httpError');

const TYPES = ['General', 'Bug Report', 'Feature Request'];
const { EMAIL_USER, EMAIL_PASS } = process.env;

// Configure Transporter (Use your Gmail App Password)
// See: https://support.google.com/accounts/answer/185833
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: EMAIL_USER,
    pass: EMAIL_PASS // Your Gmail App Password (NOT your normal password)
  },
  connectionTimeout: 10000,
  socketTimeout: 20000
});

// POST /api/v1/feedback
router.post('/', verifyApiToken, rateLimit({ windowMs: 60 * 60_000, max: 5 }), async (req, res) => {
  const { message, type } = req.body;
  if (!TYPES.includes(type)) throw httpError(400, 'Please choose a feedback type.');
  if (typeof message !== 'string' || !message.trim() || message.length > 5000) {
    throw httpError(400, 'Please write a message of at most 5000 characters.');
  }
  if (!EMAIL_USER || !EMAIL_PASS) throw httpError(503, 'Feedback is not available right now.');

  try {
    // Plain text only: with an html part, users could put markup and links into the mail.
    await transporter.sendMail({
      from: EMAIL_USER,
      to: process.env.FEEDBACK_TO || EMAIL_USER,
      replyTo: req.user.email,
      subject: `[StreamTitle Beta Feedback] ${type}`,
      text: `From: ${req.user.email}\nType: ${type}\n\nMessage:\n${message}`
    });
  } catch (error) {
    console.error('Email Error:', error.message);
    throw httpError(502, 'Failed to send feedback. Please try again later.');
  }
  res.json({ success: true });
});

module.exports = router;
