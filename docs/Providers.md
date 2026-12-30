# Providers and authentication

## Setup and imports

In **Providers → Connect provider** choose API / Local, Bulk import or Accounts. API connections use the exact displayed URL. Individual custom gateways must be explicitly entered. Use a clean HTTPS base including its API version, with no query, fragment, embedded credentials or model path. For a local API use `127.0.0.1`, `localhost` or `[::1]`. The compatible gateway needs a `GET /models` response with a `data` array of model IDs and OpenAI-style streaming `POST /chat/completions`. A successful catalog request does not establish generation, quota or billing privileges.

Bulk examples (illustrative values only):

```dotenv
OPENAI_API_KEY=replace-me
ANTHROPIC_API_KEY=replace-me
GEMINI_API_KEY=replace-me
```

```json
{"providers":[{"provider":"OpenRouter","apiKey":"replace-me"},{"provider":"Groq","key":"replace-me"}]}
```

Plain text accepts `Provider: value`, `Provider=value`, whitespace pairs or a key per line. The main process uses known names and a small set of provider-specific prefixes; ambiguous credentials default to **Skip / unknown**. Review the selected destinations and authorize them. The import UI displays opaque references and suffixes after parsing. No endpoint guessed by a language model can receive a key. Unknown domains must be added separately. Importing a file does not delete the original.

## Adapter coverage

Provider endpoints and supported operations are defined in `shared/core.ts` and `desktop/providers.ts`. All service access depends on the account, region, availability and enabled models. A provider listing does not imply every capability of the provider is implemented.

| Connection | Catalog / text path | Extra support |
|---|---|---|
| [OpenAI](https://developers.openai.com/api/docs/models) | `/v1/models`, native Responses | Recognized GPT Image, Sora 2, legacy Speech and transcription models; research web search; exposed reasoning summaries |
| [Anthropic](https://platform.claude.com/docs/en/api/models/list) | `x-api-key`, version header, paged `/v1/models`, native Messages | Claude API, including Sonnet where listed |
| [Gemini](https://ai.google.dev/gemini-api/docs/openai) | API key, paged `v1beta/models` and OpenAI-compatible chat | Reported token limits; does not assume a free project |
| [OpenRouter](https://openrouter.ai/docs/api-reference/models/get-models) | `/key`, `/models`, chat completions | Uses route prices, context, modalities, tool support and explicit zero-priced `:free` routes |
| [DeepSeek](https://api-docs.deepseek.com/), [Groq](https://console.groq.com/docs/openai), [Mistral](https://docs.mistral.ai/), [xAI](https://docs.x.ai/), [Qwen](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope), [NVIDIA](https://build.nvidia.com/), [Hugging Face](https://huggingface.co/docs/inference-providers/) | Bearer token, provider-specific compatible base, model list, streaming chat | International DashScope default. Recognized Groq Whisper via catalog; selected Grok image/video routes. |
| [ElevenLabs](https://elevenlabs.io/docs/api-reference/models/list) | `xi-api-key`, models and voices | Speech, recognized Scribe IDs, Music; optional manually enabled documented Music models for authorized plans |
| [Ollama](https://docs.ollama.com/openai), [LM Studio](https://lmstudio.ai/docs/developer/openai-compat), [llama.cpp](https://github.com/ggml-org/llama.cpp) | Loopback compatible model list and streaming chat | Run the local server separately. Cloud-tagged Ollama models are not marked free. |
| [Stable Diffusion WebUI](https://github.com/AUTOMATIC1111/stable-diffusion-webui/wiki/API) | Loopback `/sdapi/v1/sd-models` and `/upscalers` | txt2img, img2img, masks, image expansion, seed, CFG, steps, negative prompt, batch and available extra-single-image upscalers |
| Windows Speech | Desktop `System.Speech` voices | Local WAV generation, rate, voice and installed languages |
| Custom gateway | HTTPS or loopback, optional bearer token | Compatible chat; recognized OpenAI media contracts only. Additional compatible providers require no code changes. |
| Cerebras, Cloudflare Workers AI, Z.ai, Cohere, Kilo Gateway, Pollinations, ChatAnywhere, OrcaRouter, UnoRouter, AgentRouter, FreeModel, Free GPT API, SilvrAI, Relay.fast, Coarena, Numes, Puter, 100millionseek, BlazeAPI | Bearer token, OpenAI-compatible base | Added as named adapters with their documented bases. Cloudflare needs the account ID in the base URL; Cohere and Cloudflare use their native model-list endpoints. Puter's OpenAI endpoint may not expose `/models` (HTTP 404 on discovery). |

### User-declared free connections

In **Free only** routing, the word `free` in a model's ID or display name counts regardless of case or separator: for example, `model:free`, `model-free`, `free/model`, and `Model (Free)`. A catalog's explicit `isFree: true` and eligible local inference also count. If a provider has no Free-labeled models, **Treat as free** lets its unpriced or zero-priced models qualify under your own free-tier agreement. The switch does not override a published positive price. Model Details shows what made a route eligible alongside any catalog price. Providers control actual billing, quotas and limits.

On 2026-12-15 the maintainer imported 24 user-supplied connections this way. Model discovery succeeded for 21 (Google AI Studio 70, NVIDIA 34, Groq 11, Cerebras 3, OpenRouter 469, Mistral 51, Cloudflare 27, Z.ai 13, Cohere 17, Kilo 464, ChatAnywhere 34, Pollinations 521, OrcaRouter 220, Numes 321, Relay.fast 95, UnoRouter 260, 100millionseek 2, FreeModel 5, Free GPT API 4, SilvrAI 673, BlazeAPI 90 models). Coarena (HTTP 503), AgentRouter (HTTP 401) and Puter (HTTP 404 on `/models`) were added without models; press Refresh in Providers to retry discovery. A Groq connection added earlier through the UI was updated to the same key and marked free instead of duplicated.

The [models.dev](https://models.dev/) public API supplements exact provider/model IDs for supported API adapters. Retrieval is cached in memory for up to 24 hours, with route data saved in SQLite. It receives no credential or user prompt. Provider-reported limits take priority. Missing context remains unknown in the UI; the execution adapter uses a conservative internal budgeting fallback. Directory data is not evidence of free-tier access. Catalog prices are base rates in USD per million tokens where available. Policies compare base text rates; they do not calculate the final invoice or infer zero cost from a missing price.

## Consumer accounts

Reviewed 2026-12-15:

- [GPT-6 Luna API](https://developers.openai.com/api/docs/models/gpt-6-luna) lists `gpt-6-luna`, with no free API tier. [ChatGPT's model picker](https://help.openai.com/en/articles/20001354-choosing-a-model-in-chatgpt) describes separate Free and Go consumer access. [Codex plan access](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) varies. The [OpenCode ChatGPT integration](https://opencode.ai/docs/providers/) documents Plus/Pro. No assumption is made that Free or Go works with the third-party bridge.
- **Link existing ChatGPT connection** requires a separate running, trusted OpenCode v2 service with a single OpenAI OAuth connection. Connect in that client's own flow first. The station asks its local service for enabled OpenAI chat models and uses `experimental/generate/text`. The station does not copy the account's OAuth tokens. The bridge sends a quoted transcript as a user request, not a privileged system prompt. It validates structured tool requests against the current tool schemas, then delegates to the same OpenCode permission checks. It offers no token-stream timing or native multimodal transport. It was not live-tested with a signed-in service.
- [Anthropic's authentication policy](https://code.claude.com/docs/en/legal-and-compliance) restricts third-party use of Claude.ai credentials. Claude Sonnet is a family; use actual IDs listed by your authorized API connection. No free third-party Sonnet access is claimed.
- [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) varies by model and project. No authorized fixed API model ID for the consumer “Gemini Auto” selection was established. The app does not map it to a chosen Gemini model.
- ChatGPT, Claude, Gemini, Suno and Udio website links are **manual access** in the user's browser. No scraping, credential capture, session replay or CAPTCHA handling. No Suno or Udio programmatic adapter is included.

Import, alias grouping, modality detection and refresh require no intelligence model. The selector groups normalized names and versions, retaining exact wire IDs for each provider. A grouped label is not independent verification of gateway claims.

## Media notes

- [Image API](https://developers.openai.com/api/docs/guides/image-generation): reference plus optional alpha mask for edits. Use a matching-size transparent mask. Local diffusion uses a white editable region. Extend canvas prepares a 25% border on each side with a corresponding mask. Results depend on the model.
- [Sora](https://developers.openai.com/api/docs/guides/video-generation) and [xAI video](https://docs.x.ai/developers/model-capabilities/video/generation): recognized listed models only. Video uses async submission/status polling; Sora remix takes an existing provider video ID. Remote cancellation is not guaranteed. xAI media downloads require a recognized HTTPS host.
- [OpenAI speech](https://developers.openai.com/api/docs/guides/text-to-speech) and [transcription](https://developers.openai.com/api/docs/guides/speech-to-text): the legacy models are being retired. Only use listed, still-enabled endpoints. Realtime replacement workflows are not implemented.
- [Eleven Music](https://elevenlabs.io/docs/api-reference/music/compose): when the catalog omits Music, the provider row offers an explicit entitlement declaration to add documented `music_v1`, `music_v2` and `music_v2_5` routes. Lyrics, style and genre are included in the prompt. Exact lyric fidelity is not guaranteed. Instrumental uses the provider flag. No audio samples or demonstration files are substituted.

For a new compatible service use the gateway form. For a new protocol, extend catalog normalization and authenticated transport in `desktop/providers.ts`, add a native OpenCode protocol mapping or media generator and tests. Adapter modules are compiled in, not dynamically loaded from untrusted downloads.
