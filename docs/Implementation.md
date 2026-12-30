# Implementation report — 0.1.0

This is a working first release. It does not have complete parity with OpenCode's clients or every provider's first-party studio.

## Feature matrix

| Area | Implemented | Verification and boundaries |
|---|---|---|
| Windows desktop | Custom title bar, icon and splash, native picking/export dialogs, three modes, sidebar, details, command search, settings, SQLite and Windows credential encryption | Electron desktop tested on Windows x64 at regular and reduced window sizes. No signing certificate. |
| Chat | Live OpenCode v2 sessions, streamed Markdown, highlighted code, attachments, per-turn model selection, context estimate, session search, rename, branch, interrupt, compact, revert | Live local chat and restart tested. Search indexes the title and most recent 100,000 characters of text. Context compaction, attachments and arbitrary model switches require a compatible model. |
| Agent | Build, Plan, tool-free Chat, custom agent, system prompt, project instructions, diff, Git status, approvals, file and shell tools, subagents, MCP, plugins, skills, slash commands | Actual bundled engine tested against a controlled model for approval, file creation, branch, revert and interruption. Additional OpenCode configuration through files. No built-in terminal emulator, MCP OAuth wizard or complete subagent timeline. One foreground agent turn at a time. |
| Discovery | Named APIs, compatible gateways, local engines, bulk import and review, exact model IDs, stale refresh, missing-model detection, capability and metadata sources | Local discovery tested. Catalog access is distinct from inference entitlement. Missing catalog rows are hidden, not treated as permanent removal. |
| Model tests | Manual sequential tests per provider and model, cancellation, availability, rolling speed and first-token averages | Test requests use quota. Known mandatory-thinking routes are skipped. Reasoning defaults may vary on gateways without a disable switch. |
| Selector and routing | Search, family/provider/context/speed/modality/free filters, recent and favorites, speed tiers, context and input/output tooltips, route pinning, seven policies, retry guidance | Free only by default. Unknown rates require explicit authorization. Fallback is conservative: same verified key, compatible wire protocol, explicit rejection, no accepted stream. No automatic cross-model fallback. Names alone cannot merge models. |
| Reports | Five-sample speed and TTFT, user thresholds, provider and model rankings, route reliability, last success, temporary and permanent status, workload-specific generation latency | Timing tests exercise partial samples, rolling windows, recovery and 429. No extrapolated quota or TTFT. Media buckets approximate comparable loads, not model quality. Quota display is limited to exposed headers. |
| Image | Local Stable Diffusion WebUI protocol; selected OpenAI and xAI models. Prompt reuse, reference, edit, mask, expansion, upscaling, seed, batch and negative prompts per adapter | Live local 512×512 generation and preview tested. Other image operations depend on provider capabilities and were not all exercised. |
| Video | Sora and xAI job creation, polling, image references, duration, resolution, playback and export, Sora remix | Controlled HTTP contract tests only. No live cloud video test. No video timeline, Veo, Kling or Wan adapter. |
| Speech | Windows Speech, selected OpenAI Speech and ElevenLabs TTS, script preview, voices, rate, language and delivery per adapter, decoded waveform, playback and export | Windows voices and playable WAV verified. Preview is a real short generation and can consume quota. Cloud speech adapters await credentials. |
| Music and transcription | ElevenLabs Music, style/lyrics/instrumental/duration controls, transcription through recognized OpenAI, Groq or ElevenLabs IDs | No live music or cloud transcription test. No Suno/Udio API, voice cloning or live dubbing. |
| Accounts | Existing signed-in OpenCode v2 ChatGPT bridge; manual browser links | The bridge requires a separate external account connection and uses an experimental API. No other subscription is presented as an API. |

## Known limitations

- No provider-specific credential was supplied with an authorized cloud test destination. Live tests used loopback servers and Windows Speech. The user must supply their own authorized credentials and engines. No paid API, official consumer session or third-party MCP connection was exercised.
- Catalog APIs can omit models or advertise ones unavailable to a particular key. Some endpoints accept only a subset of modeled controls. Untested cloud APIs may change schemas or reject a request. Incorrect or unsupported models may appear in the general catalog, not in a studio.
- Free-only gating assumes any connection explicitly declared local actually runs locally. The station cannot determine the billing arrangement behind an arbitrary local proxy. Directory information can be stale. Unreported credit balances and reset times remain unknown.
- A transport timeout or connection loss after dispatch can leave remote work running. Stop interrupts local work; it does not guarantee a remote refund or deletion. Interrupted jobs are not automatically resubmitted. Attachments are limited to 20 MB each. Generated assets are buffered in memory for preview and export; large videos can be memory-intensive.
- Remote account requests are single-response, text only, and can fail under account policy. Structured-text tools depend on correct model formatting. ChatGPT free model availability inside the official consumer app does not confer third-party rights.
- The app has a local activity list and basic crash logs, not a full recovery UI. Uninstalling the software may leave the per-user data directory in place. Portable packages are self-contained binaries, not portable vaults.
- Dependencies were checked with npm audit. The packaging toolchain has outstanding moderate glob/minimatch advisories. The main program is bundled, so an empty runtime npm dependency tree is not a complete security audit.

## Reproducible checks

```powershell
npm.cmd run check
npm.cmd test
npm.cmd run build
node tests/desktop.mjs
npm.cmd run dist
node tests/desktop.mjs --packaged --image
```

`npm test` uses temporary databases, local fixtures and the real OpenCode executable. Eleven automated cases passed during development:

The 0.3.1 suite has 24 automated tests, including grouped activity, alias and build grouping, media classification, sequential speed tests, cancellation, full-access edits and approval-based edits. Run `node tests/selector.mjs` after building to exercise the selector and activity UI against a controlled streaming server. `node tests/packaged-smoke.mjs` checks packaged launch, the test panel and browser panel. GUI plugins built for OpenCode Desktop’s Solid host are listed through the engine API but their panels are not rendered by AgentClstr; server plugins, tools, hooks, commands, agents and RPC registrations run in the bundled engine.

`tests/desktop.mjs` is an Electron Playwright run in a new temporary profile. It requires a one-model OpenAI-compatible **local** server at `127.0.0.1:19452/v1` (override with `TEST_BASE`) and an installed Windows desktop voice. The test sends a dummy vault value to that local server. `--image` additionally expects Stable Diffusion WebUI-compatible inference at `127.0.0.1:19453/sdapi/v1`. `--packaged` launches the unpacked Windows executable. Screenshots go to `.local/`. `tests/harness.ts` is a separate optional live local-model check run with `npx tsx tests/harness.ts`.

The development desktop run used llama.cpp b13335 with SmolLM2-135M-Instruct Q4_K_M, Windows Speech with installed English voices and stable-diffusion.cpp bb5af6a with SDXS tiny distilled Q8_0. It generated real chat output, a 4.87-second WAV and a 512×512 image. Tests verified a nonempty decoded waveform, restarted the app, restored a conversation and refreshed a credential-bound provider. These models and test servers are not part of the distribution.

Public read-only discovery through the registry adapter on 2026-12-15 returned 469 OpenRouter listings (13 explicitly free), 105 Hugging Face listings and 33 NVIDIA listings. These were catalog checks without user credentials or cloud generation. Counts are observations, not promises of continued availability.

## Windows release verification

The unsigned 0.1.0 unpacked executable and single-file portable launcher were both started from a temporary working directory with a new profile. Playwright connected to each production renderer using Chromium's debugging protocol, verified an `app.asar` URL and exercised the following:

| Check | Result |
|---|---|
| `node tests/desktop.mjs --packaged --image` | Passed onboarding, provider connection, live local streaming, performance UI, command palette, WAV duration and waveform, 512×512 image across a mode change, restart, conversation restore and vault refresh. |
| `node tests/desktop.mjs --packaged --portable` | Passed portable extraction, onboarding, chat, keyboard command search, speech, waveform, restart, conversation restore and vault refresh. This run did not request another image. |
| Credential handling | Dummy credential absent from plaintext checks on the vault blob, SQLite database and OpenCode runtime configuration. |
| Fresh source build | Extracted source to a separate directory, installed via `npm ci --offline` from the populated cache, rebuilt, and compared generated `app/` files byte for byte. |
| Packaging | NSIS installer generated; installation and uninstallation not exercised. ZIP runtime entries checked with `tests/verify-release.mjs`. The release folder contains SHA-256 checksums. |

Earlier test runs exposed an empty-registry startup issue, an OpenCode pagination limit, an incorrect test tool schema and a blocked local waveform fetch. These were corrected. Direct Playwright Electron startup timed out on packaged apps, so packaged tests launch the binaries normally with a temporary local debugging port. An automated portable mouse click during command-palette opening was unstable; the portable check uses keyboard confirmation. Manual mouse behavior during that transition has not been independently verified.
