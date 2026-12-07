/**
 * server/netlify/functions/gemini-live-token.js
 * Issues short-lived Gemini Live API tokens so the browser never sees the real key.
 *
 * Env vars (Netlify → Site settings → Environment variables):
 *   GEMINI_API_KEY      – required, your Google AI Studio key (never commit it)
 *   GEMINI_LIVE_MODEL   – optional, defaults to gemini-4-live
 *   ALLOWED_ORIGIN      – optional, defaults to https://stacey77.github.io
 *
 * Front end: set in index.html
 *   <meta name="gemini-live-token-endpoint" content="https://<site>.netlify.app/.netlify/functions/gemini-live-token">
 *
 * Each token allows one live session, must be used within 1 minute and expires after 30 minutes.
 */

'use strict';

const DEFAULT_MODEL = 'gemini-4-live';
const TOKEN_URL = 'https://generativelanguage.googleapis.com/v1beta/auth_tokens';

// Per-instance rate limit (resets on cold start; use a shared store for production).
const rateLimitMap = new Map();
const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 5;

function getClientIP(headers) {
  return headers['x-forwarded-for']?.split(',')[0]?.trim() || headers['x-real-ip'] || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    rateLimitMap.set(ip, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= MAX_REQUESTS_PER_WINDOW) return false;
  entry.count += 1;
  return true;
}

function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || 'https://stacey77.github.io',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
    body: JSON.stringify(body),
  };
}

exports.handler = async function (event) {
  if (event.httpMethod === 'OPTIONS') return jsonResponse(204, {});
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Method Not Allowed' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return jsonResponse(503, { error: 'Gemini Live is not configured.' });

  if (!checkRateLimit(getClientIP(event.headers || {}))) {
    return jsonResponse(429, { error: 'Too many requests. Please try again shortly.' });
  }

  const model = process.env.GEMINI_LIVE_MODEL || DEFAULT_MODEL;
  const now = Date.now();

  try {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        liveConnectConstraints: {
          model: `models/${model}`,
          config: { responseModalities: ['AUDIO'] },
        },
      }),
    });

    if (!res.ok) {
      console.error('Gemini token error:', res.status, await res.text().catch(() => ''));
      return jsonResponse(502, { error: 'Could not create a Gemini Live session.' });
    }

    const data = await res.json();
    if (!data.name) return jsonResponse(502, { error: 'Gemini returned no token.' });
    return jsonResponse(200, { token: data.name, model });
  } catch (err) {
    console.error('Gemini token request failed:', err.message);
    return jsonResponse(502, { error: 'Could not reach Gemini.' });
  }
};
