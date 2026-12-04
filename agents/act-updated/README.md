# CodeBolt Act Agent (`act-updated`)

🤖 **A general-purpose AI coding assistant agent for the CodeBolt platform**, built on the unified agent SDK (`@codebolt/agent/unified`) and bundled with webpack for production use.

## 📖 Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Project Structure](#project-structure)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Available Scripts](#available-scripts)
- [Verification Checks](#verification-checks)
- [Build Pipeline](#build-pipeline)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

## 🎯 Overview

The **Act** agent (`@codebolt/act`, unique ID `act`) is an updated variant of the core CodeBolt coding assistant. It behaves as a pair-programming partner: it plans tasks, edits files, runs verification checks, and reports results — all driven by a carefully crafted system prompt.

The agent is intentionally small: a single entry point (`src/index.ts`) that creates an agent via `createAgent` from the unified agent SDK and wires it into CodeBolt's message loop.

### Key Benefits

- 🚀 **Pair-programming behavior**: The system prompt encodes communication, status-update, and verification rules so the agent behaves consistently
- 🛡️ **Pre-completion verification**: Lint, test, build, and typecheck gates are enforced before the agent may complete a task
- 🔧 **Unified SDK integration**: Uses `createAgent` from `@codebolt/agent/unified` with structured tool results and logging enabled
- 📦 **Self-contained bundle**: Webpack bundles the agent into a single CommonJS output, with `codeboltagent.yaml` copied into `dist/`

## ✨ Features

- **Coding assistant persona**: GPT-5-powered assistant that pair-programs with users to solve coding tasks
- **Structured tool results**: Tool outputs are returned in structured form for reliable downstream processing
- **Logging**: Agent-level logging is enabled (`enableLogging: true`) for observability
- **Message handling**: Registers a `codebolt.onMessage` handler that runs the agent and returns either the final message or a failure message
- **Role-based LLM routing**: Supports `documentationllm`, `testingllm`, and `actionllm` roles with model order preferences
- **Remix support**: The agent can be remixed (`supportRemix: true`)

## 📁 Project Structure

```
act-updated/
├── src/
│   └── index.ts              # Agent entry point (system prompt + createAgent + message loop)
├── dist/                     # Webpack build output (index.js + codeboltagent.yaml)
├── codeboltagent.yaml        # Agent manifest: metadata, LLM roles, actions, verification config
├── codeboltagent.schema.json # JSON schema for the agent manifest
├── process-polyfill.js       # Webpack process polyfill
├── webpack.config.js         # Node-target webpack build configuration
├── tsconfig.json             # TypeScript configuration
├── package.json              # Dependencies and scripts
├── update.json               # Update metadata
├── test.js                   # Local test script
└── README.md                 # This documentation
```

## 📦 Installation

### Prerequisites

- Node.js 18 or higher
- npm (or pnpm/yarn)
- Access to local CodeBolt SDKs (`@codebolt/agent`, `@codebolt/codeboltjs`) as referenced in `package.json`

### Setup

```bash
# From the agent directory
cd agents/act-updated

# Install dependencies
npm install
```

> **Note**: `@codebolt/agent` and `@codebolt/codeboltjs` are resolved from local file paths in `package.json`. Adjust these paths if your CodeBolt SDK checkout lives elsewhere.

## 🚀 Quick Start

### Development Mode

Run the agent directly from TypeScript sources:

```bash
npm run dev
```

### Production Mode

Build and run the bundled agent:

```bash
npm run build
npm start
```

### How It Runs

The agent registers itself with CodeBolt's message system:

```typescript
import codebolt from '@codebolt/codeboltjs';
import { createAgent } from '@codebolt/agent/unified';

const agent = createAgent({
  systemPrompt,
  enableLogging: true,
  structuredToolResults: true,
});

codebolt.onMessage(async (reqMessage: FlatUserMessage) => {
  const result = await agent.run(reqMessage);
  const response = result.success ? result.finalMessage || '' : result.error || 'Agent execution failed.';
  return response;
});
```

Incoming user messages are run through the agent, and the handler returns the agent's final message, or an error string if execution failed.

## ⚙️ Configuration

### Agent Manifest (`codeboltagent.yaml`)

The manifest defines how the agent is presented and routed on the CodeBolt platform:

| Field | Value | Description |
|-------|-------|-------------|
| `title` | `Act` | Display name |
| `unique_id` | `act` | Platform identifier |
| `version` | `1.2.85` | Agent version |
| `tags` | `web`, `code-generation` | Search/discovery tags |
| `supportRemix` | `true` | Allows remixing this agent |
| `actions` | `Execute` | Available user-invocable actions |

#### Agent Routing

- `worksonblankcode: true` — suited for starting projects from scratch
- `worksonexistingcode: false`
- `supportedlanguages: [web]`, `supportedframeworks: [html]`

#### Default LLM

```yaml
defaultagentllm:
  strict: true
  modelorder:
    - ollama2
```

#### LLM Roles

| Role | Purpose | Preferred Models |
|------|---------|------------------|
| `documentationllm` | Advanced documentation tasks | `gpt-4-turbo`, `gpt-3.5-turbo`, Mistral, Llama variants |
| `testingllm` | Advanced testing tasks | Same family as above |
| `actionllm` | Executing advanced actions | Same family as above |

## 🛠️ Available Scripts

```bash
npm run build     # Clean and bundle with webpack into dist/
npm run dev       # Run from source with tsx
npm run clean     # Remove dist/ via rimraf
npm start         # Run the built bundle (node index.js)
```

`prebuild` runs automatically before `build` to guarantee a clean `dist/` directory.

## ✅ Verification Checks

The agent enforces pre-completion verification, inspired by patterns from Aider, SWE-agent, Gemini CLI, and Windsurf. Before the agent may declare a task complete, the following checks are run:

| Check | Enabled | Examples |
|-------|---------|----------|
| `lint` | ✅ | eslint, flake8, golangci-lint |
| `test` | ✅ | npm test, pytest, go test |
| `build` | ✅ | npm run build, go build, cargo build |
| `typecheck` | ✅ | tsc, mypy, pyright |

Additional verification settings:

- **Timeout per check**: 60 seconds (60000 ms)
- **Skip on no project config**: yes — verification is skipped when no project config (e.g., `package.json`) is found
- **Skip for non-code tasks**: yes — documentation/config-only changes bypass verification
- **Max retries**: unlimited (`-1`) — checks are retried until fixed

## 🏗️ Build Pipeline

The agent uses a Node-target webpack build (`webpack.config.js`):

- **Entry**: `src/index.ts`, compiled with `ts-loader`
- **Output**: `dist/index.js` as `commonjs2`
- **Copy step**: `codeboltagent.yaml` is copied into `dist/`
- **Polyfills**: a custom `process-polyfill.js` and `Buffer` are provided via `ProvidePlugin`
- **Externals**: built-in Node modules (including `node:` protocol imports) stay external; `@codebolt` packages are bundled
- **Ignored modules**: optional native WebSocket deps (`bufferutil`, `utf-8-validate`) and `test/*.pdf` assets are ignored
- **Minification**: disabled for easier debugging
- **Top-level await**: enabled via webpack experiments

## 🔧 Development

### Modifying the Agent

1. Edit `src/index.ts` to adjust the system prompt or agent options
2. Edit `codeboltagent.yaml` to change routing, LLM roles, actions, or verification settings
3. Run `npm run dev` to test changes from source
4. Run `npm run build` to produce the production bundle

### Extending the System Prompt

The system prompt in `src/index.ts` governs:

- Markdown formatting and communication rules
- Status update cadence and verification workflow
- Code style and naming conventions
- TODO tracking behavior

### Validation

The manifest can be validated against `codeboltagent.schema.json`.

## 🔍 Troubleshooting

### Build Errors

```bash
npm run clean
npm run build
```

### Missing Local SDK Dependencies

`@codebolt/agent` and `@codebolt/codeboltjs` are referenced by absolute local paths. Ensure those SDK directories exist at the paths declared in `package.json`, or update the paths to match your checkout.

### Native Optional Dependencies Warnings

Warnings about `bufferutil` and `utf-8-validate` are expected — these modules are intentionally ignored by the webpack build.

## 🤝 Contributing

1. Create a feature branch
2. Make your changes in `src/` or the agent manifest
3. Verify with `npm run build`
4. Submit changes through the review merge request workflow

## 📄 License

This project is licensed under the **MIT License**.

---

**Built with ❤️ by the CodeBolt Team**
