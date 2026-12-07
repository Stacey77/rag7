# RAG7 - Multi-LLM Architecture

A modular system for orchestrating multiple Large Language Model (LLM) agents with response fusion capabilities.

## Overview

RAG7 is designed to leverage multiple LLM providers (GPT-4, Claude, Gemini) in parallel, combining their outputs through a sophisticated fusion layer. This architecture provides:

- **Redundancy**: Continue operating even if one provider is down
- **Consensus**: Combine insights from multiple models for better results
- **Flexibility**: Easy to add/remove agents or change fusion strategies
- **Robustness**: Built-in error handling and retry logic

## Architecture

```
User Request
    ↓
┌───────────────────────────┐
│   Request Distribution    │
└───────────────────────────┘
    ↓           ↓           ↓
┌────────┐  ┌────────┐  ┌────────┐
│  GPT-4 │  │ Claude │  │ Gemini │
│ Agent  │  │ Agent  │  │ Agent  │
└────────┘  └────────┘  └────────┘
    ↓           ↓           ↓
┌───────────────────────────┐
│   Response Fusion Layer   │
│  (Merge & Validate)       │
└───────────────────────────┘
    ↓
Final Response
```

## Features

### GPT-4 Agent
- ✅ OpenAI GPT-4 API integration
- ✅ Async request processing
- ✅ Context and conversation history support
- ✅ Automatic retry logic with exponential backoff
- ✅ Comprehensive error handling
- ✅ Detailed logging
- ✅ Configurable parameters (temperature, max_tokens, etc.)

### Response Fusion Layer
- ✅ Multiple fusion strategies:
  - **Consensus**: Find common elements/themes
  - **Best**: Select highest quality response
  - **Weighted**: Combine with configurable weights
  - **Concatenate**: Include all responses
- ✅ Response validation
- ✅ Confidence scoring
- ✅ Failure handling

## Installation

1. Clone the repository:
```bash
git clone https://github.com/Stacey77/rag7.git
cd rag7
```

2. Install dependencies:
```bash
pip install -r requirements.txt
```

3. For development (includes testing tools):
```bash
pip install -r requirements-dev.txt
```

4. Set up environment variables:
```bash
# Create .env file
echo "OPENAI_API_KEY=your-api-key-here" > .env
```

## Quick Start

### Basic GPT-4 Agent Usage

```python
import asyncio
from agents.gpt4 import GPT4Agent
from agents.base import AgentRequest

async def main():
    # Initialize the agent
    agent = GPT4Agent(name="my-gpt4-agent")
    
    # Create a request
    request = AgentRequest(
        prompt="Explain quantum computing in simple terms.",
        max_tokens=500,
        temperature=0.7
    )
    
    # Process the request
    response = await agent.process_request(request)
    
    # Check the response
    if response.success:
        print(f"Response: {response.content}")
        print(f"Tokens used: {response.tokens_used}")
    else:
        print(f"Error: {response.error}")

asyncio.run(main())
```

### Using the Fusion Layer

```python
import asyncio
from agents.gpt4 import GPT4Agent
from agents.base import AgentRequest
from agents.fusion import ResponseFusionLayer

async def main():
    # Initialize agents
    gpt4_agent = GPT4Agent(name="gpt4")
    # claude_agent = ClaudeAgent(name="claude")  # Coming soon
    # gemini_agent = GeminiAgent(name="gemini")  # Coming soon
    
    # Initialize fusion layer
    fusion = ResponseFusionLayer(strategy="consensus")
    
    # Create request
    request = AgentRequest(prompt="What is artificial intelligence?")
    
    # Get responses from all agents in parallel
    responses = await asyncio.gather(
        gpt4_agent.process_request(request),
        # claude_agent.process_request(request),
        # gemini_agent.process_request(request),
    )
    
    # Fuse responses
    fused = await fusion.fuse_responses(responses)
    
    print(f"Fused response: {fused.content}")
    print(f"Confidence: {fused.confidence}")
    print(f"Contributing agents: {fused.contributing_agents}")

asyncio.run(main())
```

## Configuration

### Environment Variables

- `OPENAI_API_KEY`: Your OpenAI API key (required)
- `GPT4_MODEL`: Model to use (default: "gpt-4")
- `GPT4_MAX_TOKENS`: Maximum tokens per response (default: 2048)
- `GPT4_TEMPERATURE`: Sampling temperature (default: 0.7)
- `FUSION_STRATEGY`: Fusion strategy (default: "consensus")
- `FUSION_WEIGHTS`: Agent weights for weighted fusion (format: "gpt4:1.0,claude:0.9")

### Configuration File Example

```python
from config import Config

config = Config()
config.setup_logging(level="INFO", log_file="rag7.log")

gpt4_config = config.get_gpt4_config()
fusion_config = config.get_fusion_config()
```

## Testing

Run the test suite:

```bash
pytest tests/ -v
```

Run with coverage:

```bash
pytest tests/ --cov=agents --cov-report=html
```

## Project Structure

```
rag7/
├── agents/
│   ├── __init__.py
│   ├── base.py              # Base classes for all agents
│   ├── gpt4/
│   │   ├── __init__.py
│   │   └── agent.py         # GPT-4 agent implementation
│   └── fusion/
│       ├── __init__.py
│       └── layer.py         # Response fusion layer
├── tests/
│   ├── __init__.py
│   ├── test_gpt4_agent.py
│   └── test_fusion_layer.py
├── config.py                # Configuration management
├── examples.py              # Usage examples
├── requirements.txt         # Production dependencies
├── requirements-dev.txt     # Development dependencies
└── README.md
```

## API Reference

### AgentRequest

```python
@dataclass
class AgentRequest:
    prompt: str                              # The prompt to send
    context: Optional[Dict[str, Any]]        # Additional context
    max_tokens: Optional[int]                # Maximum response tokens
    temperature: Optional[float]             # Sampling temperature
    metadata: Optional[Dict[str, Any]]       # Request metadata
```

### AgentResponse

```python
@dataclass
class AgentResponse:
    content: str                             # Response content
    agent_name: str                          # Name of responding agent
    model: str                               # Model used
    timestamp: datetime                      # Response timestamp
    tokens_used: Optional[int]               # Tokens consumed
    metadata: Optional[Dict[str, Any]]       # Response metadata
    error: Optional[str]                     # Error message if failed
    success: bool                            # Success status
```

### GPT4Agent

```python
agent = GPT4Agent(
    name="my-agent",                         # Agent name
    api_key="key",                           # OpenAI API key
    model="gpt-4",                           # Model to use
    config={}                                # Additional config
)

response = await agent.process_request(request)
```

### ResponseFusionLayer

```python
fusion = ResponseFusionLayer(
    strategy="consensus",                    # Fusion strategy
    config={"weights": {...}}                # Strategy-specific config
)

fused = await fusion.fuse_responses(responses)
```

## Roadmap

- [x] GPT-4 agent implementation
- [x] Response fusion layer
- [x] Error handling and retry logic
- [x] Comprehensive testing
- [ ] Claude agent implementation
- [ ] Gemini agent implementation
- [ ] Advanced fusion strategies
- [ ] Streaming support
- [ ] Rate limiting and quotas
- [ ] Caching layer
- [ ] Metrics and monitoring

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT License

## Contact

For questions or issues, please open an issue on GitHub.

---

# Stacey Williams – Digital Business Card PWA

A Progressive Web App (PWA) digital business card for **Stacey Williams**, Certified Service Technician at Mercedes-Benz of Collierville.

## Features

- 📇 One-tap phone, email, maps, and website links
- 📋 Clipboard copy for phone & email
- 📥 Download vCard (`.vcf`) contact file
- 🔗 Web Share API (native share sheet on mobile)
- 🌗 Light / dark theme toggle (persisted to `localStorage`)
- 📱 Installable PWA with offline shell support
- 🤖 AI assistant with local FAQ fallback (optional server for live LLM)

---

## Running locally

No build step required. Serve the repo root over HTTPS (required for Service Worker and Clipboard API):

```bash
# Using the built-in Python server (HTTP only – SW won't register)
python3 -m http.server 8080

# Recommended: use a tool that supports HTTPS / proper headers
npx serve .
# or
npx http-server . -p 8080 --cors
```

Then open `http://localhost:8080/rag7/` (note the `/rag7/` base path which matches the GitHub Pages project-site URL).

---

## Deploying to GitHub Pages

1. Push to the `main` branch (or configure your GitHub Pages source branch).
2. In **Settings → Pages**, set the source to the branch root.
3. The site will be available at `https://<username>.github.io/rag7/`.

The service worker and manifest are already configured for the `/rag7/` base path.

---

## Enabling the AI assistant (optional)

The chat panel works in **local FAQ mode** by default – no server or API key needed.

To enable a live LLM (OpenAI-powered), deploy the included Netlify function:

### Deploy to Netlify

1. Import the repo into Netlify (or use the CLI).
2. In **Site settings → Environment variables**, add:
   - `OPENAI_API_KEY` – your OpenAI secret key (never commit this!)
   - `OPENAI_MODEL` – optional, defaults to `gpt-4o-mini`
3. Netlify will auto-deploy the function from `server/netlify/functions/chat.js`.
4. Your function endpoint will be:
   ```
   https://<your-site>.netlify.app/.netlify/functions/chat
   ```
5. Add a `<meta>` tag inside `<head>` in `index.html` to point the front end at it:
   ```html
   <meta name="chat-endpoint" content="https://<your-site>.netlify.app/.netlify/functions/chat">
   ```

> **Security note**: The API key is only used server-side inside the Netlify function. It is **never** exposed to the browser or committed to the repository. See [SECURITY.md](SECURITY.md) for the full policy.

### Local development of the server

```bash
cd server
cp ../.env.example .env   # fill in your OPENAI_API_KEY
npm install -g netlify-cli
netlify dev               # starts the function on http://localhost:8888
```

---

## Voice: talk to the assistant (optional)

The chat panel has a **mic button** (talk), a **speaker toggle** (spoken replies on/off) and a **⚙ voice settings** panel with four engines:

| Engine | Cost / setup | Speaking | Listening |
|---|---|---|---|
| **Natural browser voices** (default) | Free, nothing to set up | Best human-sounding voice the browser has: Microsoft *Online (Natural)* neural voices in Edge, Google voices in Chrome, Siri/Premium on Apple. Robotic voices are ranked last. | Browser speech recognition (falls back to Whisper where unsupported, e.g. Firefox) |
| **Microsoft neural voices** (Azure) | Azure Speech key | Azure neural voices: Ava, Andrew, Emma, Brian, Jenny, Aria… ("Load all Microsoft voices" lists every English neural voice) | Azure speech-to-text |
| **Open source** (Kokoro + Whisper) | Free, no key, runs in the browser | [Kokoro-82M](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) (Apache-2.0) | [Whisper](https://huggingface.co/Xenova/whisper-base.en) (MIT) |
| **Google Gemini Live** | Gemini API key | Real-time, bidirectional audio conversation: talk naturally and interrupt mid-sentence. Transcripts appear in the chat. | Same live stream |

**Hands-free** mode (in settings) listens again automatically after each spoken reply.

Keys typed into the settings panel are stored only in that browser. For a public site, deploy the token functions so visitors never need a key and your real keys stay server-side:

1. In Netlify **Environment variables**, add `GEMINI_API_KEY` (optional `GEMINI_LIVE_MODEL`, default `gemini-4-live`) and/or `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION`.
2. Set the endpoints in the `<head>` of `index.html`:
   ```html
   <meta name="gemini-live-token-endpoint" content="https://<your-site>.netlify.app/.netlify/functions/gemini-live-token">
   <meta name="azure-speech-token-endpoint" content="https://<your-site>.netlify.app/.netlify/functions/azure-speech-token">
   ```

`gemini-live-token` hands out single-use [ephemeral tokens](https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens) (30-minute expiry); `azure-speech-token` hands out 10-minute Azure tokens.

---

## Environment variables reference

| Variable | Required | Default | Description |
|---|---|---|---|
| `OPENAI_API_KEY` | ✅ (server only) | – | OpenAI secret key |
| `OPENAI_MODEL` | ❌ | `gpt-4o-mini` | OpenAI chat model |
| `GEMINI_API_KEY` | ❌ (server only) | – | Enables Gemini Live voice tokens |
| `GEMINI_LIVE_MODEL` | ❌ | `gemini-4-live` | Gemini Live model |
| `AZURE_SPEECH_KEY` | ❌ (server only) | – | Enables Microsoft neural voice tokens |
| `AZURE_SPEECH_REGION` | with key | – | Azure Speech region, e.g. `eastus` |

See `.env.example` for a template.

---

## Project structure

This repository contains **three independent layers**:

### 1 · PWA digital business card (repo root)

```
rag7/
├── index.html          # Main PWA page
├── style.css           # All styles (dark + light theme)
├── app.js              # Core interactivity (clipboard, share, theme, install)
├── vcard.js            # vCard download helper
├── chat-ui.js          # AI assistant chat panel
├── voice.js            # Two-way voice (browser, Microsoft, open-source, Gemini Live)
├── sw.js               # Service worker (cache + offline fallback)
├── manifest.json       # PWA manifest
├── .env.example        # Server env-var template
├── .gitignore
├── README.md
├── SECURITY.md
└── server/
    └── netlify/
        └── functions/
            ├── chat.js               # Serverless AI proxy (Netlify)
            ├── gemini-live-token.js  # Gemini Live ephemeral tokens
            └── azure-speech-token.js # Azure Speech tokens
```

### 2 · Advanced Python robotics / AGI package (`robot_agi/`)

```
robot_agi/
├── advanced/           # Core Python library (14 capability sub-packages)
├── config/             # Feature flags & hyperparameter defaults (YAML)
└── tests/              # Full unittest suite – run with:
                        #   python3 -m unittest discover -s robot_agi/tests -v
```

See [`robot_agi/README.md`](robot_agi/README.md) for a full breakdown of every sub-package.

### 3 · Ingenium business intelligence system (`ingenium/`)

A two-hemisphere system — **Company Intelligence** (strategy, customer data,
goals, knowledge, brand) and **Agent** (research, create, outreach,
follow-up, optimize) — connected through one integration layer (CRM, web
builder, email, finance, analytics, calendar) so the brain can think,
connect, and execute. Run its tests with:

```bash
python3 -m unittest discover -s ingenium/tests -v
```

See [`ingenium/README.md`](ingenium/README.md) for the full architecture.
