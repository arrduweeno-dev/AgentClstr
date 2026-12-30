# Contributing to AgentClstr

Use Windows x64 with Git for Windows and Node.js 24 LTS. From a fresh checkout, run the same checks as Windows CI.

```powershell
npm.cmd ci
npm.cmd run check
npm.cmd test
npm.cmd run build
```

Run `npm.cmd start` to rebuild and launch the desktop app. The automated suite uses temporary profiles, local test servers and the bundled OpenCode executable. See the [implementation report](docs/Implementation.md) for optional tests that require local models or a desktop voice.

## Changes

- Edit React views in `ui/`, Electron services in `desktop/`, and routing and model helpers in `shared/`. The build regenerates `app/` and the Windows icon.
- Add a regression test for a bug fix. For UI work, include a screenshot with personal information removed.
- Describe how you tested the change and any provider-specific assumptions. Keep credentials, logs, local profiles and generated builds out of commits and issues.
- Use [private vulnerability reporting](SECURITY.md) for sensitive reports.

## Windows packaging

Close running copies of the release before packaging. Use a clean checkout to avoid mixing artifacts from separate builds. Update the version in both package files together.

```powershell
npm.cmd run dist
npm.cmd run verify:release
node tests/packaged-smoke.mjs
```

The build writes an installer, portable executable, ZIP and unpacked runtime to `release/v<version>/`. Verification checks file presence, size and required ZIP entries and writes `SHA256SUMS.txt`. The smoke test launches the unpacked app in a temporary profile.

For ZIP-only builds with the unpacked runtime present, run `npm.cmd run verify:release -- --zip-only`. This writes `SHA256SUMS-zip.txt` and skips the installer and portable executable.

Distribute binaries as GitHub Release assets. GitHub generates source archives from tags. The local packaging commands do not publish anything.
