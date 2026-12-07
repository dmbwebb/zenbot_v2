# Aware Project Guide

## Ownership

This codebase is yours: what it's for and how it's built are your call, and you'll keep building on it. Merge duplicated code you touch rather than adding a parallel copy, and fix nearby bugs you find rather than only reporting them. Check with Duncan before changing behaviour nobody asked for, and name every change, small ones included, in your closing report.

## Project Overview
Aware (formerly ZenBot — renamed in v3.12; only the user-facing name changed, while the repo, bundle ID `com.duncanwebb.zenbot`, xcodegen project/scheme/target names, `zenbot://` scheme, localStorage keys, and the `zenbot-cache-vN` prefix all keep `zenbot`) is a personal AI meditation guide grounded in Joseph Goldstein's *The Experience
of Insight*. Browser-only (no backend): Claude generates vipassana-style guided meditations,
ElevenLabs Eleven v3 (Theo Silk or Artaius, picked at random per sit) voices them by default (with GPT Audio 1.5 available), a cumulative practice journal feeds every prompt, and a curated
knowledge base distilled from the book grounds the teaching voice.

## Architecture
Vanilla JS globals, no frameworks, no build step. Load order in `index.html` matters:
`config → storage → kb → journal → prompts → llm → tts → audio → native → ui → main`.

| File | Owns |
|---|---|
| `js/config.js` | VERSION, model registry, and GPT Audio/ElevenLabs voice configuration |
| `js/storage.js` | localStorage (settings `zenbot_settings_v1`, journal `zenbot_journal_v1`, imported readings) |
| `js/kb.js` | loads `kb/*.json`; pickReading / matchTechnique / currentPathStage / pickTalkTheme |
| `js/journal.js` | session records, stats/streak, Retreat Path progression |
| `js/prompts.js` | ALL prompt builders — shared teacher system prompt (purpose + KB voice and principles) |

Prompt design (v3.19, Duncan's direction): each prompt gives the purpose, the audience, the rough length, and only the format the app parses (tags, `[PAUSE MM:SS]` lines, the notebook's four headers), then lets the model work out the teaching. Don't add rule lists, question templates, rotation schemes or per-turn scripts; the v3.13–3.15 interview "moves"/"angles" machinery was removed for being formulaic. Judge prompt changes with the live eval: `node kb_build/teacher_eval/run_eval.mjs --via cli --repo <checkout> --out <dir>` (gitignored; `--via cli` runs on the logged-in Claude subscription instead of API credit, `--repeat 2` samples interviews twice) and `python3 kb_build/teacher_eval/metrics.py <dir>...` for question shape and closing length.

Post-sit reflection (v3.3) is a chat interview, not a one-shot: `Prompts.reflectionInterview` turns must be exactly one `<question>` or `<closing>` tag; the wrap-up call `Prompts.reflection({includeResponse})` updates the notebook/suggestion from the whole transcript (`session.interview`, also fed into `practitionerContext`).

Walking meditation (v3.19): the home "Walking" row opens the composer in walking mode (`UI.openComposer({walking: true})`, which hides the Spoken guidance switch and asks "Where you'll walk": `path` back and forth, or `outdoors`). Sessions get `mode: 'walking'` and `walking: 'path'|'outdoors'`; the script, pre-sit word, interview and wrap-up prompts all say so, and the script uses the `intentions_walking` technique. Audio is the same timeline as a sit, so it keeps playing in a pocket with the screen locked. Retreat Path sits use the Path screen's own `pathDuration` setting (never the quick-start Minutes field) and auto-start after a reading-length countdown (`UI._scheduleAutoStart`; cleared by any `showScreen` off prepare).

Retreat Path v2 (v3.7): 31 waypoints in 7 arcs — `kb/path.json` stages carry `arc` + `short` (map mini-description) on top of the original fields. Journal path state is `{v: 2, stage, frontier, sitsAtStage}`: `frontier` is the furthest unlocked waypoint, `stage` the one selected for practice; revisiting an earlier stage never advances progress (`recordPathSit` counts only at the frontier). Pre-v2 journals migrate at read time via `PATH_V2_STAGE_MAP` in storage.js — old 13-stage numbers land on the waypoint where that teaching now begins. The Path screen trail (`UI.renderPath`/`_drawSpine`) is a Catmull-Rom spline through the waypoint dots, redrawn by a ResizeObserver; the path's length/guidance controls live in the `#pathOptionsSheet` sheet (opened from the docked practice bar's duration chip), so Playwright `fill`/`click` needs `[data-nav="path"]` and the sheet open first (JS `.click()` works regardless).

Native-app shell (v3.17): five tab screens (`home`/`path`/`journal`/`teacher`/`settings`) under a fixed top bar (title on the left that shrinks under a frosted bar on scroll; the seven-day practice ticks on the right of every tab, as Duncan asked) and a floating glass tab bar. `prepare`/`sit`/`reflect` are full-screen flows (`body.in-flow` hides both bars; each has its own `.flow-bar`). Secondary tasks are bottom sheets (`Sheets.open/close` in `js/native.js`, drag-to-dismiss; `showScreen` closes them all); a journal row pushes `#sessionDetail` (`PushPage`, edge-swipe back; re-tapping the tab pops it); a sit left running shows `#miniPlayer` above the tab bar. One surface level only: inset-grouped white `.group` lists on paper, never a card inside a card. Settings save as they change (no Save button). `body[data-current]` names the screen for CSS; never put `data-screen` on `<body>` (it would match `[data-screen=…]` section selectors). Fonts are bundled in `assets/fonts/` (no Google Fonts fetch).
| `js/native.js` | iOS behaviours the screens are built from: sheets, pushed page, keyboard tracking (`--kb`, `body.keyboard-open`), `confirmAction` action sheet, `Haptics` (posts to the wrapper's `zenbotHaptics` handler) |
| `js/llm.js` | Anthropic browser client (always streams; SSE parse) + OpenAI fallback |
| `js/tts.js` | ElevenLabs per-block voice (plain text on v3; `<break>` tags + previous/next_text on older models); GPT Audio 1.5 alternative with verbatim transcript checks |
| `js/audio.js` | builds sits as a mono 22.05kHz Int16 WAV timeline (silence = free zeros), plays via ONE `<audio>` element + Media Session — on iOS only `<audio>` survives screen lock (Web Audio gets "interrupted"); never regress to BufferSourceNode playback |
| `js/ui.js` | screen router + flows (prepare/sit/reflect/journal/teacher/settings) |
| `js/main.js` | boot, event wiring, keyboard shortcuts, SW registration |

## Critical API facts (verified Jun 2026 — don't regress these)
- Anthropic browser CORS opt-in header: `anthropic-dangerous-direct-browser-access: true`; `anthropic-version: 2023-06-01`.
- Models: `claude-opus-5-5` is the default AND the quick model (Duncan's choice, Nov 2026; storage.js moves a saved Claude model to it once via `opus55DefaultApplied`, and a later re-pick sticks); `claude-fable-5-1` and `claude-sonnet-5-5` stay selectable; OpenAI `gpt-6.1-sol`, `gpt-6-astra`, `gpt-6-luna`. `CONFIG.modelUpgrades` maps retired IDs to successors and storage.js migrates a saved choice. All three Claude models reject `temperature`/`top_p` and explicit `thinking` configs — never send them. They always think, a `thinking` block may precede the text block, and thinking tokens count toward `max_tokens`, so keep generous limits: Sonnet 5.5 at its default effort once spent all 600 pep-talk tokens thinking (`stop_reason: max_tokens`), so quick calls send `output_config.effort: 'low'` (`CONFIG.quickEffort`) with a 2000-token cap. Main calls send no effort, so Opus 5.5 runs at its API default, `medium`.
- Provider routing (v3.20, `LLM.provider`): a call goes to the provider whose registry lists the model saved in Settings when that provider's key is set, quick calls included; otherwise Anthropic, then OpenAI. Before v3.20 any saved Anthropic key won, silently swapping a chosen GPT model for Opus.
- Every Anthropic call sends `fallbacks: 'default'` with `anthropic-beta: server-side-fallback-2026-07-01` (a safety decline is retried server-side on Anthropic's recommended model; the CORS preflight allows `anthropic-beta`). `stop_reason: refusal` (the whole chain declined) throws, like `max_tokens`.
- Always stream Anthropic calls (`LLM.complete` streams under the hood) — long non-streamed generations drop.
- ElevenLabs: `POST /v1/text-to-speech/{voice_id}?output_format=mp3_44100_128`, header `xi-api-key`; on older models `voice_settings.speed` exists (default 1.0); break tags `<break time="1.0s" />` max 3s, sparse use only; `previous_text`/`next_text` for prosody continuity. Default: Theo Silk `UmQN7jS1Ee8B1czsUtQh` on `eleven_v3`, picked by Duncan from a 93-clip listening test (Oct 2026) over Onyx and George; community-library voices work by ID without adding them to the account. Auto prefers ElevenLabs whenever its key exists; storage.js runs a one-time `theoSilkDefaultApplied` migration (George → Theo, explicit `openai` engine → `auto`). Since v3.21 the default is the rotation entry `alternate:theo-artaius` (`CONFIG.elevenlabs.voiceRotations`): `TTS.pickElevenVoice()` picks Theo Silk or Artaius `b7MDAvO8w5EIC2H7xdXI` at random once per sit in `audio.processScript`, passed to every block as `voiceId`; a one-time `theoArtaiusAlternateApplied` migration moves installs on Theo alone to it.
- Eleven v3 (verified Oct 2026): `previous_text`/`next_text` → 400 `unsupported_model`; `voice_settings.speed` and `<break>` tags are silently ignored; stability takes only 0, 0.5 or 1. So v3 gets plain text with no speed, and the Pace slider is hidden. `eleven_v4` is also accepted by the API but undocumented.
- The `env.local.js` ElevenLabs key is permission-scoped: text-to-speech, `/v2/voices` and `/v1/shared-voices` (library search) work; `/v1/models` and `/v1/user/subscription` return 401 `missing_permissions`, so probe a model ID with a short TTS call instead.
- Voice auditions: `kb_build/voice_audition.py <outdir>` (gitignored) renders one passage across OpenAI and ElevenLabs library voices as loudness-matched mp3s for Duncan to compare; edit its voice lists for a new round.
- GPT Audio 1.5: `POST /v1/chat/completions`, `modalities: ['text','audio']`, WAV output; Onyx is its default voice. The API offers 13 voices (cedar, marin, ballad, verse, fable beyond the 8 in `openaiVoices`); ChatGPT-app voices like Spruce are not available. The returned transcript must match the script after removing non-spoken `[pause]` annotations; a mismatch can retry twice, then fails loudly.
- No API keys live in this repo or on the Pages site — Duncan pastes them into Settings (localStorage).

## Knowledge base (kb/)
- `principles.json` (style guide + principles + talk themes), `techniques.json` (instruction modules), `path.json` (Retreat Path stages): paraphrased, committed.
- `readings.json` (verbatim passages + pith quotes): **gitignored — never commit or publish** (repo is public, GitHub Pages live). Import into browsers via Settings → Readings.
- `kb_build/` (gitignored): raw per-chapter extracts from the book, research notes, build scripts. Source book: `~/Downloads/experience_of_insight_goldstein/`. `kb/*.json` is the live source and has been hand-edited since the build (31-stage path, style-guide bans); `kb_build/principles.json` and `kb_build/path.json` are stale build outputs (13 stages), so never copy `kb_build` over `kb`.
- Prompt builders in `prompts.js` must keep working when any KB file is missing (hosted version without readings).

## iOS wrapper (ios/)
SwiftUI + WKWebView over a custom `zenbot://` scheme; bundles the web app + full KB via `sync_webapp.sh` (gitignored copy — always re-run after web edits). `webkit.messageHandlers.zenbotAudio.postMessage('play')` activates AVAudioSession lazily; `zenbotHaptics` plays native haptics. TestFlight: `./testflight.sh` (needs the one-time ASC app record — see ios/README.md).
- Keyboard: the web view uses `.ignoresSafeArea(.container)`, NOT `.ignoresSafeArea()`, so SwiftUI shrinks it above the keyboard and docked composers rise with it. Ignoring the keyboard region too makes WKWebView shift the whole page, fixed bars included, off the top. The web-form accessory bar (‹ › ✓) is removed by `WebView.hideFormAccessoryBar` (a runtime subclass of the content view with a nil `inputAccessoryView`).
- Screenshot tour (Debug builds only): `ios/screenshot_tour/shoot.sh <sim-udid> <outdir> [--no-build] [scene-glob]` builds, then launches the app once per `scenes/*.js` with `fixture.js` (a few weeks of fake practice, LLM/TTS stubbed, audio muted) through the `-AwareDebugJSFile` launch argument and saves a real simulator screenshot. Add a scene for any new screen state. Keyboard checks need real taps (the `codex-cu` computer-use server can tap the Simulator window; `cmd+k` toggles its software keyboard).
- In an isolated worktree, copy gitignored `env.local.js` and `kb/readings.json` as real local files before syncing; symlinks that escape the worktree are rejected by the iOS bundle build.
- When polling `asc_api.py status` for a new upload, match the specific `build N:` line — a bare grep for `VALID` hits the older builds' lines and reports success before the new build is even listed. Run it with `~/.venvs/lifecoach/bin/python` — system `python3` lacks the `jwt` module.

## Version Management
- Bump `VERSION` in `js/config.js` AND the cache name in `sw.js` (`zenbot-cache-vN`) for any change — the SW serves stale assets otherwise.

## Testing
- NEVER run `./test.sh` — it is a legacy v2 dev launcher, not a test suite: it `kill -9`s every process on ports 8000–8003 (including the live lifecoach GUI backend) and opens Chrome.
- `kb_build/smoke_test.py` is gitignored (main repo only) and asserts literal guidance/VERSION strings — update its expected strings in the same session as any guidance wording or version change, or it reports spurious failures.
- The simulator's AVAudioSession is a stub — device-only session bugs (e.g. the v3.0 "freezes at 0.2s" play-message `setActive` race) do NOT reproduce there. Unit-test session lifecycle via the injectable `AudioSessionControlling` in ZenBotTests; never add `setActive` calls around playback start.
- iOS tests: `cd ios && xcodegen generate && xcodebuild test -project ZenBot.xcodeproj -scheme ZenBot -destination 'platform=iOS Simulator,id=<sim>' -derivedDataPath DerivedData` (PlaybackTests loads the real web app over zenbot:// in a real WKWebView). E2EFlowTests drives full user flows (path duration → auto-start → back-to-reading → interview → journal/path state) the same way, with LLM/TTS stubbed in-page; NativeUXTests covers the shell (tab scroll memory, sheets, mini player, autosaving Settings, pushed journal detail, no form accessory bar) — ALWAYS re-run `./sync_webapp.sh` after web edits or the tests exercise the stale bundle. `xcodegen` lives at `~/.local/bin/xcodegen` on the Big Mac.
- `python3 -m http.server 8777` in the repo, then `~/.venvs/lifecoach/bin/python kb_build/smoke_test.py` (headless Playwright; checks all screens, settings persistence, journal render, prompt builders, PWA assets).
- `node tests/llm_test.mjs` checks the model registry, the saved-model migration, the Anthropic request contract (fallbacks, effort, no sampling/thinking params) and refusal/length handling.
- `node tests/tts_test.mjs` checks provider routing, the GPT Audio request contract, transcript fidelity/retry behavior, and streaming-WAV header repair.
- Playwright's chromium has no mp3 codec — audio decode paths can't be smoke-tested headlessly; test bells/TTS in real Safari/Chrome.
- Live API integration tests may use keys from gitignored `env.local.js`; never print, copy into tracked fixtures, or commit them. API research notes live in `kb_build/research_anthropic.md` (+ `research_apis_verified.md` when present).

## Deployment
GitHub Pages from `main` → http://www.duncan-webb.com/zenbot_v2/. Remember: anything committed is public.
- Work happens on the local `v3` branch, which has no remote. Publishing to the web means `git push origin v3:main` (a fast-forward, every commit made public); v3.21 was published that way on 2026-12-07 after a history scan for keys, book passages and personal details. Each publish is Duncan's call, so ask before treating it as a routine deploy step, and rescan the new commits first.
