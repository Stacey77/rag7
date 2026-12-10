// Copy to voice.config.js, pick ONE engine, and add <script src="voice.config.js"></script> before voice.js in index.html.

// A. Gemini Live: low-latency two-way audio with tool calls. Needs server/voice-server.mjs with GEMINI_API_KEY.
window.NOVA_VOICE = { engine: "gemini", tokenUrl: "/api/gemini-token", model: "gemini-3.8-live", inRate: 16000, outRate: 24000 };

// B. Self-hosted full duplex on your GPU: Kyutai Unmute (its STT + TTS with Claude or any OpenAI-compatible LLM behind it),
//    or a Moshi / Nemotron gateway that speaks the same /v1/realtime events. Unmute sends Opus at 24 kHz:
//    pass encode(int16Array) -> base64 Opus and decode(base64) -> Float32Array from an Opus library.
// window.NOVA_VOICE = { engine: "realtime", wsUrl: "wss://voice.example.com/v1/realtime", voice: "default", inRate: 24000, outRate: 24000 };

// C. Cheapest fallback: the browser's own speech recognition and voice, with Claude through server/voice-server.mjs.
// window.NOVA_VOICE = { engine: "claude", claudeUrl: "/api/claude", lang: "en-US" };

// Published as a Claude artifact, no config is needed: the page uses the artifact's dictation, Claude and voice.
