<p align="center"><img src="art/squid.png" width="100" alt=""></p>
<h1 align="center">AgentClstr</h1>

<p align="center">
  <a href="https://github.com/arrduweeno-dev/AgentClstr/releases/download/v0.5.0/AgentClstr-Setup-0.5.0.exe"><strong>Download for Windows x64</strong></a> ·
  <a href="https://github.com/arrduweeno-dev/AgentClstr/releases/download/v0.5.0/AgentClstr-0.5.0-portable.exe">Portable EXE</a> ·
  <a href="https://github.com/arrduweeno-dev/AgentClstr/releases/download/v0.5.0/AgentClstr-0.5.0-win.zip">ZIP</a> ·
  <a href="https://github.com/arrduweeno-dev/AgentClstr/releases">All releases</a>
</p>

**A Windows desktop app for AI chat, coding, image and video generation, speech, and music.** Connect local models and hosted providers, compare their speed, and choose which connection handles each request.

[Provider setup](docs/Providers.md) · [Architecture](docs/Architecture.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

| Workspace | What you can do |
| --- | --- |
| Agent & Chat | Chat with models, plan changes, and review file edits and shell commands with OpenCode. |
| Image & Video | Generate media, supply reference files, and track queued jobs. |
| TTS & Music | Use offline Windows Speech or connect an audio provider. |

![AgentClstr setup with the electric-blue squid](docs/images/setup.png)

## New in 0.5.0

Search 116 connection options by name or host. This version adds [80 providers](docs/Providers.md#additional-providers), including Together AI, Fireworks AI, DeepInfra, Moonshot AI, and Vercel AI Gateway.

Open **Providers → Connect provider**. Where available, choose **Preview public models without a key** to browse a live catalog. Enter your provider key and choose **Connect & discover** to load models for use. A public listing does not grant inference access.

<details>
<summary>Preview the provider search and live model filter</summary>

![Searching the DeepInfra public catalog](docs/images/catalog.png)

</details>

## Install on Windows

Choose the installer for a Start menu entry, the portable EXE for a single download, or the ZIP to keep the runtime in a folder. For the ZIP, extract everything and open **AgentClstr.exe**. All three use the same per-user profile. Builds are unsigned.

The blue squid swims and spins while AgentClstr works. It stays still when Windows requests reduced motion.

<details>
<summary>Preview model testing with a local demo provider</summary>

![Choosing model endpoints to benchmark](docs/images/models.png)

</details>

## Run from source

Use Windows x64, Node.js 24 LTS, npm, and Git for Windows. Run these commands in PowerShell from the project directory.

```powershell
npm.cmd ci
npm.cmd start
```

The first install and launch require internet access. The build includes OpenCode. Bring your own local inference server or provider account for model inference. No model weights are bundled.

## Before you connect

- **Billing** — Routing defaults to **Free only**. Model names can qualify a route even when pricing is positive. Check the provider's rates before sending prompts or running benchmarks.
- **Privacy** — Hosted requests send data to the selected provider. History, logs, and generated files are stored locally without archive encryption. See [storage and recovery](docs/Architecture.md#storage-and-recovery).
- **Agent permissions** — Use trusted workspaces. Full access allows file changes and shell commands as your Windows user without individual approvals.

## First use

1. Choose **Get started** or **Skip setup**. Setup can be reopened in Settings.
2. To try audio without an API key, choose **Providers → Connect provider → Use Windows Speech · offline**. In **TTS & Music**, enter a script, choose a voice and select **Generate speech**.
3. For a local conversation, start Ollama, LM Studio or a compatible local server with a loaded chat model. Select the corresponding connection and verify the loopback API URL. For example, a standard llama.cpp server uses `http://127.0.0.1:8080/v1`. Choose **Chat** first; Build and Plan work best with a model that supports tools.
4. For local images use **Stable Diffusion WebUI** with `--api` or a server implementing its `/sdapi/v1` endpoints. Choose a checkpoint in Image & Video.
5. To use a metered API, add a connection, then open the routing control at the upper right. Select a policy other than **Free only** and explicitly enable paid and unpriced requests. Both steps are required. A local connection is a declaration that the server runs locally without metered upstreams. Use **Custom gateway** for paid or unknown proxies, including loopback proxies.
6. Choose a model first. In its provider dropdown select an endpoint, then choose the model row. You can also open the details chevron to pin a route. A star adds a favorite. Hover the three indicators for speed, provider-specific context and I/O. The application only sends benchmarks when you start a test.

## Navigation

| Shortcut | Action |
| --- | --- |
| Ctrl+1 / 2 / 3 | Switch workspaces |
| Ctrl+K or Ctrl+F | Search commands, sessions, models and jobs |
| Ctrl+N | New conversation |
| Ctrl+M | Search models for the current task; arrows and Enter select |
| Ctrl+B | Collapse or restore the sidebar |
| Ctrl+, | Settings |
| Enter / Shift+Enter | Send / newline |
| Esc | Close a dialog or expanded preview |

Right-click a session to rename, branch or delete. Use `/models`, `/new`, `/diff`, `/compact` or a configured OpenCode command. An undo action can revert tracked file changes; it cannot reverse shell or network effects. The workspace picker switches projects. OpenCode may ask for approval in Agent & Chat while another studio is open.

## Model suggestions

The model menu prioritizes recent free models from three different labs, showing fewer when necessary. The newest pick stays visible while the other slots rotate each minute. Selecting a recommendation pins the displayed connection. Release metadata includes an offline [models.dev](https://models.dev/) snapshot; maintainers can update it with `node shared/update-releases.mjs`. Unknown release dates use version clues within a lab.

Metadata and grouping run locally from provider catalogs. Versioned builds stay separate and raw model IDs remain available in provider details.

## Experimental Claude web bridge

Choose Providers → Connect provider → Accounts → I use Claude Free · Connect. Sign in on the visible Claude site and keep it open. Start a new session, select Build and use the normal send arrow. The separate Copy & open Claude shortcut is manual only.

This experimental integration sends quoted text history and tool results to the site. Use a trusted workspace. Only marked replies from the visible assistant message can request one of the offered file, search or shell tools. Tool arguments pass schema checks and OpenCode permissions. Ten web submissions maximum per turn. Account tier is user-declared, not verified; model and quotas are controlled by Claude. Site changes, sign-in restrictions, language or message formatting can prevent the bridge from working. Disconnect to remove its isolated browser storage. Tested against a controlled composer, not a signed-in Claude account.

## Development

See [Contributing](CONTRIBUTING.md) for tests, packaging, and release verification. The [original implementation report](docs/Implementation.md) records early feature coverage and test limitations.
