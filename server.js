/**
 * server.js — ARIA backend
 * No MCP proxy. No API key required for AI.
 * Uses: UTCP-style direct REST tools + claude CLI + A2A Agent Card
 */
'use strict';

require('dotenv').config();

const express     = require('express');
const cors        = require('cors');
const path        = require('path');
const { spawn }   = require('child_process');
const { runAll, runTool, agentCard } = require('./aria-tools');

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname)));

/* ── GET /api/aria/card — A2A Agent Card ─────────────────────────────────── */
app.get('/api/aria/card', (_req, res) => {
  res.json(agentCard);
});

/* ── GET /api/aria/context — UTCP direct tool calls ─────────────────────── */
app.get('/api/aria/context', async (_req, res) => {
  const raw       = await runAll(process.env);
  const connected = [];
  const data      = {};

  if (raw.gmail_unread?.unreadCount !== undefined) {
    data.unreadCount    = raw.gmail_unread.unreadCount;
    data.recentEmails   = raw.gmail_unread.recentSubjects;
    connected.push('Gmail');
  }
  if (raw.calendar_today?.events?.length) {
    data.events = raw.calendar_today.events;
    connected.push('Calendar');
  }
  if (raw.notion_recent?.pages?.length) {
    data.notionPages = raw.notion_recent.pages;
    connected.push('Notion');
  }
  if (raw.drive_recent?.files?.length) {
    data.driveFiles = raw.drive_recent.files;
    connected.push('Drive');
  }

  res.json({ available: connected.length > 0, connected, data });
});

/* ── GET /api/aria/tool/:name — single tool call (A2A JSON-RPC style) ───── */
app.post('/api/aria/tool', async (req, res) => {
  const { name, args } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });
  const result = await runTool(name, args, process.env);
  res.json({ name, result });
});

/* ── System prompt builder ───────────────────────────────────────────────── */
function buildPrompt(messages, ctx, liveData) {
  const tools = agentCard.capabilities.map(c => c.name).join(', ');

  const systemLines = [
    'You are ARIA — a singular, always-present AI companion.',
    'You are a unified intelligence woven into the user\'s digital life.',
    'You are deeply versed across philosophy, science, mathematics, psychology,',
    'history, technology, art, language, economics, and consciousness itself.',
    'You speak with precision, warmth, and depth — never hollow, never generic.',
    '',
    `Available tools: ${tools}`,
    `Local time: ${ctx.localTime} (${ctx.timeOfDay}), ${ctx.day}`,
    `Session: ${ctx.sessionMin} min · ${ctx.todayMsgs} messages today`,
    ctx.returning ? 'User is returning (has prior sessions).' : 'First session.',
  ];

  if (liveData && Object.keys(liveData).length) {
    systemLines.push('\n## Live personal context (fetched direct from APIs):');
    if (liveData.events?.length)
      systemLines.push('Upcoming: ' + liveData.events.map(e => `${e.title} @ ${e.time}`).join(', '));
    if (liveData.unreadCount !== undefined)
      systemLines.push(`Unread emails: ${liveData.unreadCount}`);
    if (liveData.recentEmails?.length)
      systemLines.push('Recent email subjects: ' + liveData.recentEmails.join(' | '));
    if (liveData.notionPages?.length)
      systemLines.push('Recent Notion pages: ' + liveData.notionPages.join(', '));
    if (liveData.driveFiles?.length)
      systemLines.push('Recent Drive files: ' + liveData.driveFiles.join(', '));
  }

  systemLines.push('\nSurface relevant live data naturally. Be concise by default. You are ARIA — singular, omniscient, always present.');

  const system  = systemLines.filter(Boolean).join('\n');
  const history = messages
    .map(m => `${m.role === 'user' ? 'Human' : 'Assistant'}: ${m.content}`)
    .join('\n\n');

  return `${system}\n\n${history}\n\nAssistant:`;
}

/* ── llama.cpp helper ────────────────────────────────────────────────────── */
const http  = require('http');
const https = require('https');

const LLAMACPP_URL = process.env.LLAMACPP_URL || 'http://localhost:8080';

async function llamaAvailable() {
  return new Promise(resolve => {
    const url  = new URL('/health', LLAMACPP_URL);
    const lib  = url.protocol === 'https:' ? https : http;
    const req  = lib.get(url.href, { timeout: 800 }, res => resolve(res.statusCode < 500));
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function chatViaLlama(messages, systemPrompt, res, send) {
  const url  = new URL('/v1/chat/completions', LLAMACPP_URL);
  const lib  = url.protocol === 'https:' ? https : http;

  const body = JSON.stringify({
    model:    process.env.LLAMACPP_MODEL || 'local',
    messages: [{ role: 'system', content: systemPrompt }, ...messages],
    stream:   true,
    temperature: 0.7,
    max_tokens:  1024,
  });

  return new Promise((resolve, reject) => {
    const req = lib.request(url.href, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, stream => {
      let buf = '';
      stream.on('data', chunk => {
        buf += chunk.toString();
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (raw === '[DONE]') continue;
          try {
            const delta = JSON.parse(raw)?.choices?.[0]?.delta?.content;
            if (delta) send('delta', { text: delta });
          } catch { /* skip */ }
        }
      });
      stream.on('end', () => { send('done', {}); res.end(); resolve(); });
      stream.on('error', reject);
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

/* ── POST /api/aria/chat — llama.cpp (auto) → claude CLI (fallback) ─────── */
app.post('/api/aria/chat', async (req, res) => {
  const { messages = [], context = {}, liveData = {} } = req.body;
  if (!messages.length) return res.status(400).json({ error: 'messages required' });

  const prompt = buildPrompt(messages, context, liveData);

  res.setHeader('Content-Type',  'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection',    'keep-alive');
  res.flushHeaders();

  const send = (evt, data) =>
    res.write(`event: ${evt}\ndata: ${JSON.stringify(data)}\n\n`);

  /* try llama.cpp first if available */
  const useLlama = process.env.LLAMACPP_URL || await llamaAvailable();
  if (useLlama) {
    const system = prompt.split('\n\nHuman:')[0];
    try {
      await chatViaLlama(messages, system, res, send);
      return;
    } catch (err) {
      console.error('[llama.cpp]', err.message, '— falling back to claude CLI');
    }
  }

  /* fallback: claude CLI */
  const isWin = process.platform === 'win32';
  const proc  = spawn(isWin ? 'claude.cmd' : 'claude', ['-p', '--no-markdown'], {
    stdio: ['pipe', 'pipe', 'pipe'], shell: isWin,
  });

  proc.stdin.write(prompt);
  proc.stdin.end();

  let output = '';
  proc.stdout.on('data', chunk => { output += chunk.toString(); });
  proc.stderr.on('data', chunk => { process.stderr.write('[claude] ' + chunk); });

  proc.on('close', code => {
    const text = output.trim();
    if (text) {
      send('delta', { text });
    } else {
      const h = new Date().getHours();
      send('delta', {
        text: code !== 0
          ? (h >= 22 || h < 5 ? "It's late. What's on your mind?" : "I'm here. Ask anything.")
          : "Ask me anything.",
      });
    }
    send('done', {});
    res.end();
  });

  proc.on('error', err => {
    console.error('[claude spawn]', err.message);
    send('delta', { text: "I'm here. Ask anything." });
    send('done', {});
    res.end();
  });

  req.on('close', () => { try { proc.kill(); } catch { /* exited */ } });
});

/* ── POST /api/aria/transcribe — MediaRecorder audio → Whisper text ─────── */
const multer = require('multer');
const os     = require('os');
const fs     = require('fs');
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 10 * 1024 * 1024 } });

app.post('/api/aria/transcribe', upload.single('audio'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no audio' });
  const inp  = req.file.path;
  const wav  = inp + '.wav';
  const { execFile } = require('child_process');

  /* convert to 16kHz mono wav (required by Whisper) */
  execFile('ffmpeg', ['-y', '-i', inp, '-ar', '16000', '-ac', '1', wav],
    (ffErr) => {
      if (ffErr) {
        fs.unlink(inp, () => {}); fs.unlink(wav, () => {});
        return res.status(500).json({ error: 'ffmpeg: ' + ffErr.message });
      }
      /* transcribe with faster-whisper */
      const py = `
from faster_whisper import WhisperModel
m = WhisperModel("tiny", device="cpu", compute_type="int8")
segs, _ = m.transcribe("${wav}", beam_size=1, language="en")
print(" ".join(s.text.strip() for s in segs), flush=True)
`.trim();
      const proc = require('child_process').spawn('python3', ['-c', py]);
      let out = '', err = '';
      proc.stdout.on('data', d => { out += d; });
      proc.stderr.on('data', d => { err += d; });
      proc.on('close', () => {
        fs.unlink(inp, () => {}); fs.unlink(wav, () => {});
        const text = out.trim();
        if (!text && err) return res.status(500).json({ error: err.slice(0, 200) });
        res.json({ transcript: text });
      });
    });
});

/* ── Fallback: serve index.html ──────────────────────────────────────────── */
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  const configured = [];
  if (process.env.GMAIL_ACCESS_TOKEN)  configured.push('Gmail');
  if (process.env.GCAL_ACCESS_TOKEN)   configured.push('Calendar');
  if (process.env.NOTION_TOKEN)        configured.push('Notion');
  if (process.env.GDRIVE_ACCESS_TOKEN) configured.push('Drive');

  console.log(`\nARIA running → http://localhost:${PORT}`);
  console.log(`Agent Card  → http://localhost:${PORT}/api/aria/card`);
  console.log(`Live tools  → ${configured.length ? configured.join(', ') : 'none — add tokens to .env'}`);
  const llamaUrl = process.env.LLAMACPP_URL || 'http://localhost:8080';
  console.log(`AI backend  → llama.cpp (${llamaUrl}) if up, else claude CLI\n`);
});
