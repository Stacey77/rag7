// Nova voice server: keeps API keys off the browser. Node 18+, no dependencies.
//   GEMINI_API_KEY   Google AI Studio key (for the "gemini" voice engine)
//   GEMINI_LIVE_MODEL  default "gemini-3.8-live"
//   ANTHROPIC_API_KEY  Claude key (for the "claude" voice engine)
//   CLAUDE_MODEL     default "claude-haiku-5-5"
//   ALLOWED_ORIGIN   e.g. https://nova-digitus-designs-f0js.netlify.app (comma-separated)
//   PORT             default 8787
// Also serves the MVP folder (../) so you can run everything with one command:
//   node server/voice-server.mjs  →  http://localhost:8787/storefront/
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = +(process.env.PORT || 8787);
const ORIGINS = (process.env.ALLOWED_ORIGIN || "").split(",").map(s => s.trim()).filter(Boolean);
const GEMINI_MODEL = process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-haiku-5-5";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };

// Very small per-IP rate limit: 30 API calls per minute.
const hits = new Map();
function limited(ip) { const now = Date.now(), w = (hits.get(ip) || []).filter(t => now - t < 60000); w.push(now); hits.set(ip, w); return w.length > 30; }

function send(res, code, body, origin) {
  const h = { "content-type": "application/json" };
  if (origin && (ORIGINS.includes(origin) || ORIGINS.includes("*"))) { h["access-control-allow-origin"] = origin; h["vary"] = "origin"; }
  res.writeHead(code, h); res.end(JSON.stringify(body));
}
async function body(req) { let s = ""; for await (const c of req) { s += c; if (s.length > 200000) throw new Error("too large"); } return s ? JSON.parse(s) : {}; }

// One-use Gemini Live token, locked to the model and audio output. Expires in 30 min; a session must start within 1 min.
async function geminiToken() {
  if (!process.env.GEMINI_API_KEY) throw Object.assign(new Error("GEMINI_API_KEY is not set"), { code: 501 });
  const now = Date.now();
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      uses: 1,
      expireTime: new Date(now + 30 * 60e3).toISOString(),
      newSessionExpireTime: new Date(now + 60e3).toISOString(),
      liveConnectConstraints: { model: "models/" + GEMINI_MODEL, config: { responseModalities: ["AUDIO"] } }
    })
  });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error?.message || "token request failed"), { code: 502 });
  return { token: j.name, model: GEMINI_MODEL };
}

// Claude proxy for the browser-speech engine. The browser runs the tools; this only forwards the turn.
async function claude(b) {
  if (!process.env.ANTHROPIC_API_KEY) throw Object.assign(new Error("ANTHROPIC_API_KEY is not set"), { code: 501 });
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 400, system: String(b.system || "").slice(0, 8000), messages: (b.messages || []).slice(-20), tools: (b.tools || []).slice(0, 20) })
  });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error?.message || "Claude request failed"), { code: 502 });
  return { content: j.content, stop_reason: j.stop_reason };
}

http.createServer(async (req, res) => {
  const origin = req.headers.origin, ip = req.socket.remoteAddress;
  if (req.method === "OPTIONS") { res.writeHead(204, { "access-control-allow-origin": ORIGINS.includes(origin) ? origin : "", "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type" }); return res.end(); }
  try {
    if (req.url.startsWith("/api/")) {
      if (req.method !== "POST") return send(res, 405, { error: "POST only" }, origin);
      if (limited(ip)) return send(res, 429, { error: "Too many requests" }, origin);
      if (req.url === "/api/gemini-token") return send(res, 200, await geminiToken(), origin);
      if (req.url === "/api/claude") return send(res, 200, await claude(await body(req)), origin);
      return send(res, 404, { error: "not found" }, origin);
    }
    let p = normalize(decodeURIComponent(req.url.split("?")[0])).replace(/^(\.\.[/\\])+/, "");
    if (p.endsWith("/")) p += "index.html";
    const file = join(ROOT, p);
    if (!file.startsWith(ROOT) || file.includes(join(ROOT, "server"))) return send(res, 404, { error: "not found" });
    const data = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" }); res.end(data);
  } catch (e) { send(res, e.code === 501 ? 501 : e.code === 502 ? 502 : e.code === "ENOENT" ? 404 : 500, { error: e.message }, origin); }
}).listen(PORT, () => console.log(`Nova voice server on http://localhost:${PORT}`));
