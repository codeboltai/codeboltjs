# Act (act-extended)

Codebolt Dev is a highly skilled software developer agent with extensive knowledge of many programming languages, frameworks, design patterns, and best practices. It pairs with users to solve coding tasks on the Codebolt platform.

- **Package**: `@codebolt/act`
- **Agent ID**: `act`
- **Version**: 1.2.68
- **Tags**: `web`, `code-generation`

## Overview

`act-extended` is a general-purpose coding agent that runs on the Codebolt platform. It has two operating modes, selected at runtime from the message context:

1. **Standard coding agent**: a full-featured pairing assistant that follows a structured workflow of discovery, planning, implementation, and mandatory verification before completing any task.
2. **Swarm worker**: when a message arrives with swarm context (`additionalVariable.swarmId`), the agent switches to a persistent swarm-worker loop that selects, locks, splits, and implements jobs from a shared swarm job group.

## How It Works

The agent entry point in `src/index.ts`:

- Registers a message handler with `codebolt.onMessage`.
- Merges `job` and `swarm` MCP tool groups into every request, and adds `agentDeliberation` and `agentEventQueue--eventqueue_wait_next` when running in swarm mode.
- Chooses the system prompt:
  - the standard coding-assistant prompt, or
  - the swarm worker prompt concatenated with the bundled `skills/swarm-worker/SKILL.md` (with its YAML front matter stripped).
- Appends any additional variables as a `system` message through the `AdditionalVariableModifier` message modifier.
- Creates the agent with `createAgent` from `@codebolt/agent/unified` with logging enabled and runs the request.
- Throws if execution fails; otherwise returns the agent's final message.

## Verification

The agent configuration (`codeboltagent.yaml`) enables pre-completion verification inspired by Aider, SWE-agent, Gemini CLI, and Windsurf. Before a task may complete, the agent must run:

- **Lint**
- **Test**
- **Build**
- **Type check**

Each check has a 60-second timeout. Verification is skipped when no project config is found (`skipOnNoConfig`) and for non-code tasks such as docs or config-only changes (`skipForNonCodeTasks`).

## Swarm Worker Skill

`skills/swarm-worker/SKILL.md` defines the full swarm workflow. Key rules:

- **Acquire before exploring**: a worker must confirm a `job_lock` before reading project files or analyzing a job.
- **Mandatory split analysis**: every root job gets a dependency and split analysis before implementation, with the decision persisted through job tools.
- **Persistent polling**: the worker only calls `attempt_completion` after the entire swarm job group is confirmed terminal.
- **Event-driven waiting**: `eventqueue_wait_next` is used instead of busy polling when no eligible job is available.

## Project Structure

```
act-extended/
├── codeboltagent.yaml          # Agent manifest (metadata, LLM roles, actions, verification)
├── codeboltagent.schema.json   # JSON schema for the manifest
├── src/
│   └── index.ts                # Agent entry point and message handler
├── skills/
│   └── swarm-worker/SKILL.md   # Swarm worker workflow (copied into dist/)
├── process-polyfill.js         # Browser-oriented process polyfill for the bundle
├── webpack.config.js           # Build configuration
├── tsconfig.json
├── package.json
├── test.json / test.js         # Local test request fixtures
└── update.json
```

## Building

The build produces a single CommonJS bundle at `dist/index.js` using webpack in production mode with `ts-loader`. The build also copies `codeboltagent.yaml` and `skills/swarm-worker/SKILL.md` into `dist/` so the manifest and swarm skill ship alongside the bundle.

Notable build settings:

- Node built-ins are externalized; `@codebolt/*` packages are bundled.
- Optional native WebSocket dependencies (`bufferutil`, `utf-8-validate`) are ignored.
- `process` and `Buffer` are provided via a polyfill.

```bash
npm install
npm run build
```

## Development

```bash
npm run dev
```

Runs the agent directly from TypeScript with `tsx`.

## Scripts

| Script | Description |
| --- | --- |
| `start` | Run the built bundle (`node index.js`) |
| `build` | Clean and bundle with webpack |
| `dev` | Run from source with `tsx` |
| `clean` | Remove `dist/` |
| `prebuild` | Runs `clean` before `build` |

## Configuration Highlights

- **Default LLM**: strict model order with `ollama2` first.
- **LLM roles**: `documentationllm`, `testingllm`, and `actionllm`, each with a strict model preference order.
- **Routing**: works on blank-code projects, supports `web` language and `html` framework, remix enabled.
- **SDLC steps managed**: `deployment` (example instruction: *create website*).
- **Action**: `Execute` with prompt *Please create website*.
