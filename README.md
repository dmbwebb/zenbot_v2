# Aware — Insight Meditation Guide

Formerly ZenBot (renamed in v3.12). Only the user-facing name changed: the repository, GitHub Pages path, iOS bundle ID and Xcode project/scheme, the `zenbot://` scheme, and localStorage keys keep the `zenbot` name.

A personal meditation guide in the spirit of Joseph Goldstein's *The Experience of Insight*.
Generates precise, vipassana-style guided meditations with Claude, speaks them with an
ElevenLabs voice, shows you something worth reading before you sit, and keeps a cumulative
practice journal that makes every next session smarter.

![Aware on iPhone: the home screen, the Retreat Path, a guided sit playing, and the post-sit chat with the teacher](docs/screenshot.png)

Runs entirely in the browser — no backend, your API keys stay in local storage.

## The flow

1. **Arrive** — choose a topic and duration (or continue the Retreat Path).
2. **Prepare** — an inspiring passage appears instantly, a short personal word from
   the teacher streams in (grounded in your practice journal), while your meditation
   is composed and voiced in the background.
3. **Sit** — bells, precise guidance, long silences. Audio keeps playing with the screen locked.
4. **Reflect** — write what you noticed, rate the sit. The teacher talks it through with you,
   and your cumulative "teacher's notebook" is rewritten to carry today into tomorrow.

Plus: **guided walking meditation** (back and forth on a short path, or out walking, with the
phone in your pocket), **Ask the Teacher** (practice Q&A chat), **Evening talks** (short
generated dharma talks), **bells-only sits** with optional interval bells, and a **Retreat
Path** that follows the book's actual 30-day instruction sequence.

## Setup

1. Open the app (GitHub Pages or `python3 -m http.server` locally).
2. In **Settings**, paste:
   - an **Anthropic API key** (Claude Opus 5.5: scripts, pep talks, reflections, chat) — required
   - an **ElevenLabs API key** (the voice) — recommended; ~£5/mo Starter tier covers daily sits
   - an **OpenAI API key** — optional fallback for both
3. Optionally import `kb/readings.json` (the verbatim readings library — not in this repo,
   see below) via Settings → Readings.
4. On iPhone: Share → Add to Home Screen for the full-screen app.

## Architecture

Vanilla JS, no build step. Script load order matters (see `index.html`).

```
js/config.js    constants, model/voice registries
js/storage.js   localStorage: settings, journal, imported readings
js/kb.js        knowledge-base loading + reading/technique/path pickers
js/journal.js   sessions, stats, streaks, path progress
js/prompts.js   all prompt builders (grounded in the Goldstein KB)
js/llm.js       Anthropic browser client (SSE streaming) + OpenAI fallback
js/tts.js       ElevenLabs v3 voice (Theo Silk) + GPT Audio 1.5 alternative, voice listing
js/audio.js     Web Audio engine: merged buffer, bells, pause/seek/skip
js/ui.js        screens & flows (home/prepare/sit/reflect/journal/teacher/settings)
js/main.js      boot + event wiring
kb/             knowledge base distilled from The Experience of Insight
```

### The knowledge base

`kb/principles.json`, `kb/techniques.json`, `kb/path.json` are paraphrased distillations
(committed). `kb/readings.json` contains verbatim book passages and is **deliberately not
committed** (copyright) — it lives only on the local machine and can be imported into any
browser via Settings. The app degrades gracefully without it.

## Privacy

- API keys are stored in `localStorage` and sent only to their own providers.
- The practice journal never leaves the browser (export/import as JSON in Journal).

## License

MIT for the code. *The Experience of Insight* © Joseph Goldstein — the readings library
is for personal use and is not distributed with this repository.
