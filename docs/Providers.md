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

## Additional providers

Version 0.5.0 adds 80 OpenAI-compatible connection presets. Search by display name, directory ID or API hostname. The directory IDs also work for explicit bulk import labels. Review the selected destination before sending a key.

**Preview** requests a live list without credentials or saved connections. The preview button is enabled for 45 endpoints that returned public catalogs in testing. Availability may change. For the others, use **Connect & discover** with the appropriate provider key. Some services list their entire catalog regardless of account permissions.

**Refresh** follows supported pagination fields and same-endpoint links, merges duplicate IDs, and keeps previous results on request errors or pagination loops. Discovery stops with an error after 500 pages. Only valid model identifiers returned by the service are imported. The UI groups related models while retaining provider-specific IDs. Media operations and tool support vary by endpoint.

The presets use fixed API bases. [Models.dev](https://models.dev/) provides directory metadata for matching IDs. It cannot change the destination of a connection.

| Provider documentation | Directory ID | API base | Public preview |
| --- | --- | --- | --- |
| [302.AI](https://doc.302.ai) | 302ai | `https://api.302.ai/v1` | — |
| [Abacus](https://abacus.ai/help/api) | abacus | `https://routellm.abacus.ai/v1` | Yes |
| [Adaption](https://docs.adaptionlabs.ai) | adaption | `https://api.prod.adaptionlabs.ai/api/v1` | — |
| [AI-ROUTER](https://ai-router.dev/openai-compatible-api-gateway/) | ai-router | `https://api.ai-router.dev/v1` | — |
| [AI/ML API](https://docs.aimlapi.com) | aimlapi | `https://api.aimlapi.com/v1` | Yes |
| [Ambient](https://ambient.xyz) | ambient | `https://api.ambient.xyz/v1` | Yes |
| [Arcee](https://docs.arcee.ai) | arcee | `https://api.arcee.ai/api/v1` | — |
| [Baseten](https://docs.baseten.co/inference/model-apis/overview) | baseten | `https://inference.baseten.co/v1` | — |
| [Berget.AI](https://api.berget.ai) | berget | `https://api.berget.ai/v1` | Yes |
| [Bothub](https://bothub.ru/models) | bothub | `https://openai.bothub.ru/v1` | — |
| [BytePlus ModelArk](https://docs.byteplus.com/en/docs/ModelArk/1529329) | byteplus | `https://ark.ap-southeast.bytepluses.com/api/v3` | — |
| [Chutes](https://llm.chutes.ai/v1/models) | chutes | `https://llm.chutes.ai/v1` | Yes |
| [CloudFerro Sherlock](https://docs.cloudferro.com/en/latest/sherlock/sherlock.html) | cloudferro-sherlock | `https://api-sherlock.cloudferro.com/openai/v1` | — |
| [Confidential AI](https://confidential.ai/docs/inference-api/get-started) | confidential-ai | `https://api.confidential.ai/v1` | Yes |
| [CoreWeave](https://docs.coreweave.com/products/inference/serverless) | wandb | `https://api.inference.wandb.ai/v1` | — |
| [Cortecs](https://api.cortecs.ai/v1/models) | cortecs | `https://api.cortecs.ai/v1` | Yes |
| [CrossModel](https://www.crossmodel.ai/docs) | crossmodel | `https://api.crossmodel.ai/v1` | — |
| [Crusoe](https://docs.crusoe.ai/serverless-inference/overview/index.html) | crusoe | `https://api.inference.crusoecloud.com/v1` | — |
| [DeepInfra](https://deepinfra.com/models) | deepinfra | `https://api.deepinfra.com/v1/openai` | Yes |
| [DigitalOcean](https://docs.digitalocean.com/products/gradient-ai-platform/details/models/) | digitalocean | `https://inference.do-ai.run/v1` | — |
| [Doubleword](https://docs.doubleword.ai/inference-api/models) | doubleword | `https://api.doubleword.ai/v1` | — |
| [Eden AI](https://docs.edenai.co) | edenai | `https://api.edenai.run/v3` | Yes |
| [evroc](https://docs.evroc.com/products/think/think.html) | evroc | `https://models.think.evroc.com/v1` | — |
| [FastRouter](https://fastrouter.ai/models) | fastrouter | `https://go.fastrouter.ai/api/v1` | Yes |
| [Fireworks AI](https://fireworks.ai/docs/) | fireworks-ai | `https://api.fireworks.ai/inference/v1` | — |
| [Friendli](https://friendli.ai/docs/guides/serverless_endpoints/introduction) | friendli | `https://api.friendli.ai/serverless/v1` | Yes |
| [GMI Cloud](https://docs.gmicloud.ai/inference-engine/api-reference/llm-api-reference) | gmicloud | `https://api.gmi-serving.com/v1` | — |
| [GreenPT](https://docs.greenpt.ai) | greenpt | `https://api.greenpt.ai/v1` | — |
| [Helicone](https://helicone.ai/models) | helicone | `https://ai-gateway.helicone.ai/v1` | Yes |
| [Hetzner](https://docs.hetzner.com/ai/inference-api/overview) | hetzner | `https://inference.hetzner.com/v1` | — |
| [Hostinger Router](https://www.hostinger.com/ai-router) | hostinger-router | `https://router.hostinger.com/v1` | Yes |
| [HPC-AI](https://www.hpc-ai.com/doc/docs/quickstart/) | hpc-ai | `https://api.hpc-ai.com/inference/v1` | — |
| [Inception](https://docs.inceptionlabs.ai/get-started/models) | inception | `https://api.inceptionlabs.ai/v1` | Yes |
| [Inceptron](https://docs.inceptron.io) | inceptron | `https://api.inceptron.io/v1` | Yes |
| [Inference](https://inference.net/models/) | inference | `https://api.inference.net/v1` | Yes |
| [io.net](https://io.net/docs/guides/intelligence/io-intelligence) | io-net | `https://api.intelligence.io.solutions/api/v1` | Yes |
| [Jiekou.AI](https://docs.jiekou.ai/docs/support/quickstart?utm_source=github_models.dev) | jiekou | `https://api.jiekou.ai/openai` | Yes |
| [LLM Gateway](https://llmgateway.io/docs) | llmgateway | `https://api.llmgateway.io/v1` | Yes |
| [LongCat](https://longcat.chat/platform/docs/) | longcat | `https://api.longcat.chat/openai` | — |
| [Meganova](https://docs.meganova.ai) | meganova | `https://api.meganova.ai/v1` | Yes |
| [Mixlayer](https://docs.mixlayer.com) | mixlayer | `https://models.mixlayer.ai/v1` | Yes |
| [Modal](https://modal.com/docs/guide/endpoints) | modal | `https://inference.us-west.modal.direct/v1` | — |
| [ModelScope](https://modelscope.cn/docs/model-service/API-Inference/intro) | modelscope | `https://api-inference.modelscope.cn/v1` | Yes |
| [Moonshot AI](https://platform.kimi.ai/docs/api/chat) | moonshotai | `https://api.moonshot.ai/v1` | — |
| [NanoGPT](https://docs.nano-gpt.com) | nano-gpt | `https://nano-gpt.com/api/v1` | Yes |
| [NEAR AI Cloud](https://docs.near.ai/) | nearai | `https://cloud-api.near.ai/v1` | Yes |
| [Nebius Token Factory](https://docs.tokenfactory.nebius.com/) | nebius | `https://api.tokenfactory.nebius.com/v1` | — |
| [Neuralwatt](https://portal.neuralwatt.com/docs) | neuralwatt | `https://api.neuralwatt.com/v1` | Yes |
| [Novita AI](https://novita.ai/docs/guides/introduction) | novita-ai | `https://api.novita.ai/openai` | Yes |
| [Ollama Cloud](https://docs.ollama.com/cloud) | ollama-cloud | `https://ollama.com/v1` | Yes |
| [OpenCode](https://opencode.ai/v2/docs/console/models/) | opencode | `https://opencode.ai/inference/openai/v1` | Yes |
| [Opper](https://opper.ai/models) | opper | `https://api.opper.ai/v3/compat` | Yes |
| [OVHcloud AI Endpoints](https://www.ovhcloud.com/en/public-cloud/ai-endpoints/catalog//) | ovhcloud | `https://oai.endpoints.kepler.ai.cloud.ovh.net/v1` | Yes |
| [Phala](https://docs.phala.com/phala-cloud/confidential-ai/confidential-model/confidential-ai-api) | phala | `https://inference.phala.com/v1` | Yes |
| [Poe](https://creator.poe.com/docs/external-applications/openai-compatible-api) | poe | `https://api.poe.com/v1` | Yes |
| [Prime Inference](https://docs.primeintellect.ai/inference/overview) | prime | `https://api.pinference.ai/api/v1` | Yes |
| [Qiniu](https://developer.qiniu.com/aitokenapi) | qiniu-ai | `https://api.qnaigc.com/v1` | Yes |
| [Regolo AI](https://docs.regolo.ai/) | regolo-ai | `https://api.regolo.ai/v1` | Yes |
| [Requesty](https://requesty.ai/solution/llm-routing/models) | requesty | `https://router.requesty.ai/v1` | Yes |
| [SambaNova](https://docs.sambanova.ai/cloud/docs/get-started/supported-models) | sambanova | `https://api.sambanova.ai/v1` | Yes |
| [Sarvam AI](https://docs.sarvam.ai/api/token-factory/models) | sarvam | `https://api.sarvam.ai/v2` | Yes |
| [Scaleway](https://www.scaleway.com/en/docs/generative-apis/) | scaleway | `https://api.scaleway.ai/v1` | — |
| [SenseNova (China)](https://platform.sensenova.cn/docs) | sensenova | `https://token.sensenova.cn/v1` | — |
| [SiliconFlow](https://cloud.siliconflow.com/models) | siliconflow | `https://api.siliconflow.com/v1` | — |
| [Standard Compute](https://docs.standardcompute.com/models) | standardcompute | `https://api.stdcmpt.com/v1` | Yes |
| [StepFun](https://platform.stepfun.ai/docs/en/overview/concept) | stepfun-ai | `https://api.stepfun.ai/v1` | — |
| [Synthetic](https://synthetic.new/pricing) | synthetic | `https://api.synthetic.new/openai/v1` | Yes |
| [Tencent TokenHub](https://cloud.tencent.com/document/product/1823/130050) | tencent-tokenhub | `https://tokenhub.tencentmaas.com/v1` | — |
| [Tenstorrent](https://console.tenstorrent.com) | tenstorrent | `https://console.tenstorrent.com/v1` | — |
| [Tinfoil](https://docs.tinfoil.sh) | tinfoil | `https://inference.tinfoil.sh/v1` | Yes |
| [Together AI](https://docs.together.ai/docs/serverless-models) | togetherai | `https://api.together.ai/v1` | — |
| [Upstage](https://developers.upstage.ai/docs/apis/chat) | upstage | `https://api.upstage.ai/v1/solar` | — |
| [Vercel AI Gateway](https://github.com/vercel/ai/tree/5eb85cc45a259553501f535b8ac79a77d0e79223/packages/gateway) | vercel | `https://ai-gateway.vercel.sh/v1` | Yes |
| [Verda](https://docs.verda.com/inference/quickstart/) | verda | `https://inference.verda.com/v1` | — |
| [Volcengine Ark](https://www.volcengine.com/docs/82379/1330310) | volcengine | `https://ark.cn-beijing.volces.com/api/v3` | — |
| [Vultr](https://api.vultrinference.com/) | vultr | `https://api.vultrinference.com/v1` | Yes |
| [Wafer](https://docs.wafer.ai/serverless/models) | wafer.ai | `https://pass.wafer.ai/v1` | Yes |
| [Xiaomi](https://platform.xiaomimimo.com/#/docs) | xiaomi | `https://api.xiaomimimo.com/v1` | — |
| [ZenMux](https://docs.zenmux.ai) | zenmux | `https://zenmux.ai/api/v1` | Yes |
| [Zhipu AI](https://docs.bigmodel.cn/cn/guide/start/pricing) | zhipuai | `https://open.bigmodel.cn/api/paas/v4` | — |
