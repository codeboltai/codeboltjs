# Act Agent (Updated)

CodeBolt-native coding agent for pair programming and code generation tasks.

This is the updated variant of the Act agent. It is built with the modern
`@codebolt/agent` unified SDK instead of the legacy `Agent`/`TaskInstruction`
classes used by the older `act` agent, and ships a TypeScript entry point that
is bundled with webpack.

## What the agent does

The agent defines a self-contained system prompt for a GPT-5-powered coding
assistant operating inside CodeBolt. For every incoming user message it:

- Runs the full agent loop (tool discovery, planning, execution, verification)
  through `createAgent` from `@codebolt/agent/unified`.
- Returns the agent's final message, or a concise error string when the run
  fails.
- Follows the CodeBolt communication conventions: Markdown-only where
  semantically correct, status updates before tool batches, and
  `attempt_completion` only after build/typecheck/lint/test verification.

The agent is wired to the CodeBolt platform through `@codebolt/codeboltjs`.

## Configuration

Agent metadata lives in `codeboltagent.yaml`:

- **title**: `Act`, **unique_id**: `act`, **version**: `1.2.84`
- **author**: `ravi`
- Tags: `web`, `code-generation`
- Agent routing: works on blank code, web language support, `html` framework
- Default LLM order: `ollama2` (strict)
- Specialized LLM roles: `documentationllm`, `testingllm`, and `actionllm`,
  each with a strict model order of `gpt-4-turbo`, `gpt-3.5-turbo`,
  `mistral7b.perplexity`, `mistral7b.any`, `llama2-70b`, `llama2-15b`, plus
  group models (`group.documentationmodels`, `group.testingmodels`,
  `group.actionmodels`)
- Managed SDLC step: `deployment` (example instruction: `create website`)
- Actions: `Execute` (executes the given task)
- Pre-completion verification: lint, test, build, and typecheck are all
  enabled with a 60-second timeout per check; verification is skipped when no
  project config exists or the change is non-code. `maxRetries: -1` keeps
  retrying until checks pass.

## Code layout

- `src/index.ts` - TypeScript entry point. Builds the system prompt, creates
  the agent with `createAgent` (with logging and structured tool results
  enabled), registers `codebolt.onMessage`, and returns the final message or
  error for each user message.
- `codeboltagent.yaml` - agent metadata, routing, LLM roles, actions, and
  verification configuration copied into the build output.
- `codeboltagent.schema.json` - JSON schema for the agent configuration file.
- `webpack.config.js` - production webpack build for the Node target. Copies
  `codeboltagent.yaml` into `dist`, provides `process`/`Buffer` polyfills,
  injects environment variables, ignores optional native WebSocket
  dependencies, and externalizes Node built-ins.
- `process-polyfill.js` - merges the browser `process` polyfill with the real
  Node environment and backfills `process.versions.node`.
- `tsconfig.json` - TypeScript configuration (`Node16` module resolution,
  strict null checks, decorator support).
- `test.js` / `test.json` - local test harness fixtures.
- `update.json` - local update metadata.

## Build

The agent compiles `src/index.ts` into `dist/index.js` (CommonJS) with
webpack and copies `codeboltagent.yaml` alongside it.

```bash
npm run build
```

## Run

```bash
npm start
```

The agent connects to the CodeBolt platform via `@codebolt/codeboltjs` and
responds to user messages routed to the `act` agent.

## Related agents

- `../act` - legacy JavaScript variant using `@codebolt/utils`
  (`Agent`/`TaskInstruction`/`SystemPrompt` classes).
- `../act-extended` - extended variant.
- `../act-claude` - Claude variant.
