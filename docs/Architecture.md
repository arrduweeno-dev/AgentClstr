# Architecture

## Runtime

Electron 45 supplies the Windows shell, Chromium renderer and Node main process. It was selected over Tauri because the official v2 OpenCode service client, the shared provider/routing layer, built-in Node SQLite and Windows-backed credential encryption can ship together without a second JavaScript sidecar or a Rust installation. This increases download and memory use. The application is Windows-only.

`ui/` is React and TypeScript. `desktop/preload.ts` passes only named IPC operations and notifications across an isolated sandbox. The renderer cannot call Node, navigate to provider pages or directly fetch from the network. Assets are returned by job ID and displayed with local blob URLs. The main process opens native dialogs and sends official website URLs to the default browser. The UI is bundled as local files. `desktop/main.ts` manages window lifecycle, attachments, Git status, configuration, and the object graph.

`shared/core.ts` defines route ranking, records and speed bands. `shared/identity.ts` groups aliases without rewriting wire IDs. `desktop/providers.ts` combines gateway-reported capabilities with exact-ID directory metadata. `desktop/benchmark.ts` handles user-started sequential tests. `desktop/media.ts` queues studio requests independently of the agent.

## Agent and permissions

`desktop/harness.ts` starts the bundled MIT-licensed OpenCode **2.5.1** executable on demand with `serve --stdio --port 0`. Authenticated loopback HTTP controls sessions. The official `@opencode/client` handles live events. OpenCode owns message history, file snapshots, project context, MCP execution, skills, compaction and subagents. Station SQLite contains a searchable session index, the last routing selection and cached previews. Switching to a different model uses the existing session's model-selection API.

The child receives a restricted environment, isolated data/config directories, disabled project OpenCode configuration, and generated model aliases. A random per-launch relay credential is valid only for registered active model turns on the ephemeral loopback listener. The relay selects the upstream from the registry, rewrites the model alias, and attaches the API credential only in the main process. It accepts only the expected POST endpoint for the active protocol. It does not forward arbitrary upstream headers or redirect credentials. A failed or partial stream is never replayed. Rate-limit fallback applies on explicit upstream rejection before response bytes, for the same model and protocol. External integrations and trusted plugins can have their own networking behavior.

Chat denies tools. Plan denies direct edits, shell and delegation. With Full access off, Build and Specialist request approval for edits and commands; external directories and dotenv reads are denied. With Full access on, Build, Specialist and General allow file operations, external directories, shell commands and tools without per-call approval. Shell commands run as your Windows user. Media generation and interactive question tools remain outside the agent client.

### Customization

Open **Settings → Agent & tools → Show configuration**. Edit the highlighted `engine/config/opencode.json`, not generated `runtime.json`. For example:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "agents": {
    "reviewer": {
      "mode": "primary",
      "description": "Read-only review",
      "system": "Review correctness and cite file paths.",
      "permissions": [
        {"action":"edit","resource":"*","effect":"deny"},
        {"action":"shell","resource":"*","effect":"deny"}
      ]
    }
  },
  "mcp": {"servers":{}}
}
```

Put project instructions in `AGENTS.md`. Define trusted skills, commands and server plugins under the isolated configuration directory following the v2 docs. Add an installed local MCP process, for example `"inventory":{"type":"local","command":["C:\\Tools\\inventory.exe"]}` inside `mcp.servers`, substituting the actual executable. Inspect loaded IDs in Settings. The integrated client does not implement interactive MCP OAuth forms. Do not store provider secrets in config. Configuration changes can require restarting the station.

References: [v2 APIs](https://opencode.ai/docs/build/api), [JavaScript client](https://opencode.ai/docs/build/client), [config](https://opencode.ai/docs/config), [permissions](https://opencode.ai/docs/permissions), [MCP](https://opencode.ai/docs/mcp-servers), [plugins](https://opencode.ai/docs/build/plugins/server), [session source](https://github.com/anomalyco/opencode/blob/dev/packages/core/src/session/session.ts), [CLI server source](https://github.com/anomalyco/opencode/blob/dev/packages/cli/src/server-process.ts), [MIT license](https://github.com/anomalyco/opencode/blob/dev/LICENSE).

## Storage and recovery

Use **Settings → Storage** for the exact data directory, normally `%APPDATA%\AgentClstr`. Portable binaries also use this per-user directory.

- `station.sqlite`, WAL and SHM: user-version migration 1; provider references, routes, preferences, favorites, jobs, sessions, measured samples, availability events, research and activity. Variable records are JSON; time series use relational columns. Refresh writes a registry transaction and never deletes measurements. Missing models are marked unlisted, not permanently removed.
- `vault/`: per-reference ciphertext through Electron's asynchronous [safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) API using Windows DPAPI. Encrypted records bind the secret to the provider ID, adapter and exact API base. Protection is tied to the Windows user, not isolation from other applications running as that user. Disconnecting deletes the ciphertext. Imports expire from memory. The application does not read environment API keys automatically.
- `engine/`: OpenCode database, restricted global config, generated runtime config, caches and OpenCode logs. `Workspace/` is the default project. `outputs/` is the default asset directory. Changing the output folder affects future jobs only.
- `station.log`: local crash diagnostics. **Diagnostics** shows recent activity. A graceful close interrupts work; unfinished rows are marked Interrupted on next launch. Remote jobs might still finish. Check the provider before resubmitting.

For backup, quit the station first, then copy the entire data directory and any relocated outputs. On failed integrity checks the database and existing sidecars are preserved in timestamped recovery copies. Restore a consistent backup with the app closed. If none exists, move the damaged files aside before restarting; an empty database cannot recover old references. Do not expect DPAPI credentials to migrate across Windows accounts.

## Measurements

Decode rate is `(output tokens − 1) / (last − first in seconds)`. Reported reasoning tokens are excluded. Missing counts use `gpt-tokenizer` and are marked estimated. Speed and first-token latency use independent arithmetic means of up to five measurable samples per route. A single chunk can measure start delay but not decode rate. User-started tests send “write a single sentence about tokens” directly to each selected API route without replay or fallback. Media latency uses the last five successes per route and workload key.
