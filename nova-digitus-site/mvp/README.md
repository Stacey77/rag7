# Nova Digitus commercial MVPs

Three static, dependency-free web apps. Each is one `index.html` that runs anywhere static files are served (Netlify, GitHub Pages, nginx, the existing `Dockerfile`).

| App | Path | What a customer does |
|---|---|---|
| Lead Engine | `lead-engine/` | Track leads on a five-stage board, approve researched candidates, log buying signals, write outreach from their product list |
| Engineering Orchestrator | `orchestrator/` | Lay out project tasks by discipline and dependency, see ready handoffs, blocked and overdue work, team load |
| App Exchange | `storefront/` | Browse the app catalog (`apps.json`), try demos, book a call, list their own app, talk to the voice assistant |

## Data

Lead Engine and Orchestrator use a small `Store` adapter:

- Published as a Claude artifact, they use the artifact's shared database (collections `leads`, `candidates`, `signals`, `drafts`, `settings` / `projects`, `tasks`, `people`).
- Served as plain files, they keep data in the visitor's browser (`localStorage`, keys `nle:*` and `neo:*`).

To make a hosted multi-customer version, replace `Store.put`, `Store.del` and `Store.startCloud` with calls to a backend (Supabase, Firebase or a small API). Nothing else in the page needs to change.

## Pricing shown in the apps

Strategy session $497 one time · Pilot $4,500 for 30 days · Ongoing $2,000 per month. All "Book" buttons go to `https://cal.com/stacey-williams-5enqex/discovery-call` with `?plan=` or `?app=` added.

## Updating the storefront catalog

`storefront/apps.json` is an array of `{id, n: name, c: category, t: tagline, s: live|beta|prototype, u: https demo link or ""}`. Regenerate it from the App Exchange `apps` collection (listed apps with a tagline).

## Voice assistant (storefront)

`storefront/voice.js` gives the page one assistant with four interchangeable engines. Every engine gets the same tools, so the assistant can search the catalog, show demo and booking links, and fill in and submit the "List your app" form by voice.

| Engine | Use it for | Needs |
|---|---|---|
| `artifact` | The published Claude artifact. Dictation, Claude with tools, spoken replies | Nothing (picked automatically) |
| `gemini` | Lowest latency, two-way audio, barge-in, native tool calls (Gemini Live, `gemini-3.8-live`) | `server/voice-server.mjs` with `GEMINI_API_KEY`; the browser only ever gets a one-use token |
| `realtime` | Own the stack on your GPU: Kyutai Unmute (`/v1/realtime`), or a Moshi or Nemotron gateway that speaks the same events | Your server URL; for Unmute, an Opus encoder/decoder passed as `encode`/`decode` |
| `claude` | Cheapest fallback that works in Chrome and Edge with any model behind the proxy | `server/voice-server.mjs` with `ANTHROPIC_API_KEY` |

Pick one by copying `storefront/voice.config.example.js` to `voice.config.js` and loading it before `voice.js`. Model names are settings (`model`, `GEMINI_LIVE_MODEL`, `CLAUDE_MODEL`).

Notes:
- `realtime` has no native tool calls, so the model is told to write action tags like `[[search_apps {"query":"crm"}]]`; the page runs and hides them.
- Moshi's own server sends binary Opus frames rather than these JSON events. Run it behind Unmute or a small gateway, or add an engine for it.
- Run the voice server with `node server/voice-server.mjs` (Node 18+, no dependencies). It also serves this folder, rate-limits API calls, and only answers browser calls from `ALLOWED_ORIGIN`.
- Listing submissions: in the artifact they go to the shared database under `listings/<visitor id>/items` (only editors and the owner can read all of them); on a static host they stay in the visitor's browser until a backend is connected.

## Run locally

```
cd nova-digitus-site/mvp && python3 -m http.server 8000
```
Then open http://localhost:8000/lead-engine/, /orchestrator/ or /storefront/.
