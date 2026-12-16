# CLI Deck

[中文](README.md) | [English](README_EN.md)

CLI Deck is an Electron desktop workspace for running and managing multiple AI CLI sessions at the same time. It places Codex, Claude Code, OpenCode, Kimi Code, or any custom CLI command in one tiled window, drives multi-CLI workflows through a unified Agent Gateway (plan → implement → review/fix loop → test), and keeps local project memory grouped by working directory.

## Features

- Starts real PTY terminal sessions inside the app instead of capturing external terminal windows.
- Automatically tiles multiple sessions, which is useful when running several Codex / Claude / OpenCode / Kimi tasks in parallel.
- Agent Gateway and Workflows view:
  - One gateway over native protocols: Claude Code (stream-json), Codex (exec JSONL + resume), Kimi Code and OpenCode (ACP over stdio).
  - Pick Planner / Implementer / Reviewer, an optional test command, and max fix rounds; the workflow runs plan, implement, review, fix loop, and test automatically.
  - Probes directory/agents and shows a valid configuration preview before starting; includes two built-in templates (Implement & review, Implement only) that only fill the form — never auto-start or overwrite unconfirmed input.
  - Runs in an isolated git worktree by default (branch `cli-deck/<runId>`); preview the diff, then apply it back through preflight → one-time confirmation. Conflicts, manual edits, missing evidence, or uncertain records block the write or require explicit manual acknowledgement; direct mode needs explicit confirmation and cannot be applied.
  - Live event stream, stage outputs, diff viewer, test log, persisted run history, agent availability probing, cancellation, history restore after restart, and protection against stale responses/long logs.
- Supports custom command, arguments, and working directory.
- Lets you decide whether each new session is recorded in Memory, which is useful for temporary or sensitive sessions.
- Session titles automatically include the tail of the current path, for example `Codex — workspace/tools`; long paths keep only the last two segments.
- Session actions: restart, duplicate, rename, copy command, open cwd, and close stopped.
- Local memory layer:
  - raw terminal log
  - session summary JSON
  - project memory JSON
  - current project and cross-project history (current/history switch, tool/failure/time filters with reset, search)
  - project detail view, open logs, export JSON/Markdown, delete project memory (raw logs kept by default), and clean expired raw logs
  - per-session recording toggle inherited from defaults; reopening legacy sessions can verify original argv and prompts for confirmation/directory replacement when summaries are missing or directories moved
- Full Chinese / English bilingual UI: switch 中文 / EN from the bottom-left corner, or choose Auto / 中文 / English in Settings (Auto follows the system language). Changes apply immediately, including run statuses, error messages, workflow events, and memory summaries.
- A restrained Codex / ChatGPT-inspired neutral UI while keeping the tiled multi-terminal workspace: a persistent New Session button in the sidebar, shared dark/light design tokens across terminals, workflows, and memory; long-path truncation, responsive narrow-window layouts, keyboard accessibility (visible focus rings, focus restore, Esc closes menus/dialogs), and `prefers-reduced-motion` support.
- Appearance theme: Auto / Light / Dark. Toggle dark/light from the sidebar footer, or follow the system theme from Settings; terminal colors and scrollbars update immediately.
- Terminal selection copy with Ctrl/Cmd+C (Ctrl+C still reaches the CLI when nothing is selected); external workflow content is rendered as plain text.
- Settings panel for language, appearance, presets, default working directory, raw log toggle, log size, and retention days.

## Supported Platforms

The main development and verification platform is currently Windows. The session launcher also supports macOS / Linux through the system shell:

- Windows: `powershell.exe`
- macOS: `$SHELL`, defaulting to `/bin/zsh`
- Linux: `$SHELL`, defaulting to `/bin/sh`

On macOS, source-based running is recommended first. A `build:mac` directory build script is provided, but macOS packaging must be run on a macOS machine.

## Run Locally

### Windows

```powershell
npm.cmd install
npm.cmd start
```

If Electron cannot write to the default `AppData` location, store runtime data inside the project:

```powershell
$env:CLI_DECK_PORTABLE_DATA='1'; npm.cmd start
```

### macOS

Install Node.js 20+ first, then run:

```bash
npm install
npm start
```

If Codex, Claude Code, OpenCode, or Kimi Code is not available in PATH, verify that each command works in a normal terminal first:

```bash
codex --version
claude --version
opencode --version
kimi --version
```

On macOS, CLI Deck starts sessions through `$SHELL -lc "<command>"`, so it reads your shell login environment. Put common CLI paths in `~/.zshrc`, `~/.zprofile`, or the config file for the shell you actually use.

### Linux

```bash
npm install
npm start
```

Linux also uses `$SHELL -lc "<command>"` to start CLI sessions. Verify that the target CLI works in a normal terminal first.

## Build

### Windows Directory Build

```powershell
npm.cmd run build:dir
```

Output:

```text
dist/win-unpacked/CLI Deck.exe
```

### Windows Portable / Installer

```powershell
npm.cmd run build
```

This target uses NSIS. If your network cannot access GitHub, use `build:dir` or pre-populate the electron-builder NSIS cache.

### macOS Directory Build

Run on macOS:

```bash
npm run build:mac
```

The output is written under the related `dist/mac*` directory. The current configuration is a directory build for local verification; formal distribution still needs icon configuration, code signing, and notarization.

## Storage (Memory and Workflows)

CLI Deck writes session memory and workflow run artifacts under Electron `userData`, not inside your source repository:

```text
<userData>/workflows/
  runs/<runId>/run.json + artifacts
  worktrees/<runId>/            (git worktree kept for inspection/Apply)

<userData>/memory/
  projects/
    <cwd-hash>.json
  sessions/
    <YYYY-MM-DD>/
      <session-id>.log
      <session-id>.json
  exports/
    <project-name>-<hash>.md
    <project-name>-<hash>.json
```

Default policy:

- Raw log limit is 20 MB per session.
- Normal raw logs are kept for 30 days.
- Failed session raw logs are kept for 60 days.
- Session JSON summaries and project memory are retained.
- Raw log toggle, size, and retention days can be changed in Settings.

## Agent Gateway and Workflows

CLI Deck prefers each CLI's native protocol instead of simulating terminal text:

| Agent | Protocol | Notes |
| --- | --- | --- |
| Claude Code | `stream-json` | Persistent `claude -p --input-format stream-json --output-format stream-json --permission-mode bypassPermissions` process, reusing one session across prompts |
| Codex | `exec --json` | One `codex exec --json` per turn; follow-ups use `codex exec resume <threadId> --json` |
| Kimi Code | ACP (stdio JSON-RPC) | `kimi acp` with `initialize` / `session/new` / `session/prompt` |
| OpenCode | ACP (stdio JSON-RPC) | `opencode acp` with `initialize` / `session/new` / `session/prompt` |

Workflow stages:

```text
Plan (optional) → Implement → Review (optional, VERDICT: PASS/FAIL) → Fix (up to maxFixRounds) → Test (optional shell command)
```

- Roles can mix CLIs, for example Planner = Claude Code, Implementer = Codex, Reviewer = OpenCode.
- The reviewer must end with `VERDICT: PASS` or `VERDICT: FAIL`; a missing verdict or exhausting max fix rounds ends the run as `needs_review`.
- Workspace preparation: when the project is a git repository and worktree isolation is checked, CLI Deck creates `<userData>/workflows/worktrees/<runId>` on branch `cli-deck/<runId>`; otherwise it runs directly in the project directory.
- Run artifacts live in `<userData>/workflows/runs/<runId>/`: `plan.md`, `implement.md`, `review-N.md`, `fix-N.md`, `diff.patch`, `test.log`, `run.json`.
- The Workflows view shows the live event stream (messages, thinking, tool calls, permission decisions), stage output, diff preview, test log, and run cancellation. Applying the worktree `diff.patch` back to the original repository goes through `prepareApply` (preflight decision + one-time ticket) and a confirmation dialog that submits `apply`; the main process validates terminal status, review/test evidence, target conflicts or manual edits, concurrency, and ticket expiry, and records writing/applied outcomes for restart recovery. Legacy direct apply calls are rejected.
- Workflow runs auto-approve permissions (ACP selects allow options, Claude Code uses bypassPermissions, Codex uses workspace-write), so keep worktree isolation enabled unless you intend direct edits.

## Non-Goals

The current version is intentionally local, deterministic, and controlled:

- It does not call cloud AI APIs to generate summaries.
- It does not run custom hook scripts.
- It does not scan the whole source repository to learn code automatically.
- It does not modify its own source.
- It does not attach already-running external terminal windows.

## Development Commands

```bash
npm test              # smoke tests (fake CLIs, no real AI inference)
npm run test:workflow # isolation / review evidence / preflight / apply / recovery (temp real Git repos)
npm run test:memory   # memory recording, search, export, cleanup, isolation
npm run test:e2e      # real Electron + preload + PTY + local echo / fixture gateway
npm run test:i18n     # zh/en key consistency check
npm start
```

Automated tests use isolated temporary userData via `CLI_DECK_USER_DATA` and controllable fixtures through `CLI_DECK_TEST_*` env vars and local fake CLIs; they never read or modify your real project memory, repositories, or AI accounts. Windows build:

```powershell
npm.cmd run build:dir
```

macOS directory build:

```bash
npm run build:mac
```

## Project Docs

- [Feature PRD and architecture design](docs/CLI_DECK_PRD.md)
- [Memory Layer PRD](docs/CLI_DECK_MEMORY_PRD.md)
- [Workbench acceptance report](docs/acceptance/cli-deck-workbench.md)

## Repository Contents

Should be committed:

- `src/`
- `docs/`
- `scripts/`
- `README.md`
- `README_EN.md`
- `LICENSE`
- `package.json`
- `package-lock.json`
- `.gitignore`

Should not be committed:

- `node_modules/`
- `dist/`
- `.electron-cache/`
- `.electron-builder-cache/`
- `.localappdata/`
- `.npm-cache/`
- `.home/`
- `.env*`
- logs and temporary files

## License

Apache-2.0
