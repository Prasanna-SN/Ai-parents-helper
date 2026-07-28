# AI Parents Helper

A web app for people who live far from their parents — usually in another country — and want
to support them well. It pairs a **Claude-powered assistant** with a set of curated
**situational playbooks** (emergencies, health routines, scams, loneliness, money, paperwork,
tech trouble, local care), plus a **best-time-to-call** timezone planner.

The playbooks live in a companion repo,
[Situational-guidance](https://github.com/Prasanna-SN/Situational-guidance), and are loaded
into the assistant's system prompt so its answers are grounded rather than generic. A snapshot
is committed here under `guidance/` so the app works out of the box.

## Features

- 💬 **Streaming chat assistant** (Claude Opus 5 via the Anthropic API) tuned for
  long-distance caregiving: emergency-first triage, no-blame scam handling, dignity-preserving
  suggestions, and a "get local help first" rule for anything urgent.
- 📚 **Playbook grounding** — eight situational playbooks injected into the system prompt
  (with prompt caching, so repeat requests are cheap).
- 🕑 **Best time to call** — pick your timezone and your parent's; see the daily windows when
  you're both awake.
- 🚀 **Quick-start chips** for the eight most common situations.

## Getting started

```bash
npm install
cp .env.example .env     # add your ANTHROPIC_API_KEY
npm start                # http://localhost:3000
```

### Updating the playbooks

The canonical playbook source is the Situational-guidance repo. To pull the latest:

```bash
npm run sync-guidance
# options:
#   GUIDANCE_REPO=<git url>  GUIDANCE_BRANCH=<branch>  npm run sync-guidance
```

## Architecture

```
public/            static frontend (vanilla JS, streaming fetch, timezone widget)
server.js          Express server; POST /api/chat streams SSE from the Anthropic API
guidance/          synced snapshot of playbooks (source of truth: Situational-guidance repo)
scripts/           sync-guidance.sh
```

Notes on the API integration (`server.js`):

- Uses `claude-opus-5` with adaptive thinking and streaming (`messages.stream`).
- The system prompt (base instructions + all playbooks) carries a `cache_control` breakpoint,
  so the large stable prefix is served from the prompt cache across requests.
- Handles `stop_reason: "refusal"` and `max_tokens` explicitly, and maps SDK error classes to
  friendly messages.

## Safety

This app provides **general information only** — not medical, legal, or financial advice.
In an emergency, always contact local emergency services first. The assistant is instructed
to make that the first step in any urgent situation.

## License

MIT
