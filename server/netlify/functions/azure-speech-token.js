/**
 * server/netlify/functions/azure-speech-token.js
 * Issues 10-minute Microsoft Azure Speech tokens so the browser never sees the real key.
 *
 * Env vars (Netlify → Site settings → Environment variables):
 *   AZURE_SPEECH_KEY     – required, your Azure Speech resource key (never commit it)
 *   AZURE_SPEECH_REGION  – required, e.g. eastus
 *   ALLOWED_ORIGIN       – optional, defaults to https://stacey77.github.io
 *
 * Front end: set in index.html
 *   <meta name="azure-speech-token-endpoint" content="https://<site>.netlify.app/.netlify/functions/azure-speech-token">
 */

'use strict';

const rateLimitMap = new Map();
const RATE_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 10;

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

  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) return jsonResponse(503, { error: 'Microsoft voices are not configured.' });
  if (!/^[a-z0-9]+$/.test(region)) return jsonResponse(500, { error: 'Invalid AZURE_SPEECH_REGION.' });

  if (!checkRateLimit(getClientIP(event.headers || {}))) {
    return jsonResponse(429, { error: 'Too many requests. Please try again shortly.' });
  }

  try {
    const res = await fetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, {
      method: 'POST',
      headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Length': '0' },
    });
    if (!res.ok) {
      console.error('Azure token error:', res.status);
      return jsonResponse(502, { error: 'Could not get a Microsoft speech token.' });
    }
    const token = await res.text();
    return jsonResponse(200, { token, region });
  } catch (err) {
    console.error('Azure token request failed:', err.message);
    return jsonResponse(502, { error: 'Could not reach Microsoft speech service.' });
  }
};
