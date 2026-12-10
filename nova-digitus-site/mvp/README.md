# Nova Digitus commercial MVPs

Three static, dependency-free web apps. Each is one `index.html` that runs anywhere static files are served (Netlify, GitHub Pages, nginx, the existing `Dockerfile`).

| App | Path | What a customer does |
|---|---|---|
| Lead Engine | `lead-engine/` | Track leads on a five-stage board, approve researched candidates, log buying signals, write outreach from their product list |
| Engineering Orchestrator | `orchestrator/` | Lay out project tasks by discipline and dependency, see ready handoffs, blocked and overdue work, team load |
| App Exchange | `storefront/` | Browse the app catalog (`apps.json`), try demos, book a call, see plans |

## Data

Lead Engine and Orchestrator use a small `Store` adapter:

- Published as a Claude artifact, they use the artifact's shared database (collections `leads`, `candidates`, `signals`, `drafts`, `settings` / `projects`, `tasks`, `people`).
- Served as plain files, they keep data in the visitor's browser (`localStorage`, keys `nle:*` and `neo:*`).

To make a hosted multi-customer version, replace `Store.put`, `Store.del` and `Store.startCloud` with calls to a backend (Supabase, Firebase or a small API). Nothing else in the page needs to change.

## Pricing shown in the apps

Strategy session $497 one time · Pilot $4,500 for 30 days · Ongoing $2,000 per month. All "Book" buttons go to `https://cal.com/stacey-williams-5enqex/discovery-call` with `?plan=` or `?app=` added.

## Updating the storefront catalog

`storefront/apps.json` is an array of `{id, n: name, c: category, t: tagline, s: live|beta|prototype, u: https demo link or ""}`. Regenerate it from the App Exchange `apps` collection (listed apps with a tagline).

## Run locally

```
cd nova-digitus-site/mvp && python3 -m http.server 8000
```
Then open http://localhost:8000/lead-engine/, /orchestrator/ or /storefront/.
