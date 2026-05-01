# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Keep it accurate to reality — no aspirational state. If you complete work that changes the architecture, update this file before committing.

## Project Overview

**runaway-bridle** — a home network infrastructure agent. Reports network/service status, identifies vulnerabilities, performs media server housekeeping, and manages container infrastructure. Not containerized yet; runs locally for now.

## Build & Run

```bash
npm run build        # Compile TypeScript
npm run dev          # Run via tsx (development)
npm start            # Run compiled JS
npm test             # Unit tests (vitest)
npm run test:integration  # Integration tests (mocked LLM by default)
npm run test:all     # Unit + integration
```

Requires `ANTHROPIC_API_KEY` in `.env` (copy `.env.example`).

Set `LLM_PROVIDER=ollama` to use a local model instead of the Anthropic API. Set `OLLAMA_BASE_URL` and `OLLAMA_MODEL` as needed.

## Architecture

> Update this section as components are built. Describe what is wired, not what is planned.

Nothing is wired yet.

## Runtime Directories

```
runtime/             # gitignored; all generated state
  logs/              # append-only agent audit trail
  sessions/          # persisted conversation/session state
  jobs/              # job store
```

## Code Patterns

- **Functional style**: export functions, not classes
- **Zod validation**: all JSON from disk or LLM responses validated with Zod schemas
- **Tests alongside source**: `foo.ts` → `foo.test.ts` in same directory
- **Integration tests**: `src/integration/*.integration.test.ts`; use mocked LLM by default; real API calls behind `USE_REAL_LLM=1`
- **Mocked LLM**: pattern-matched mock client for deterministic integration tests

## Integration Test Requirements

Every feature that touches the agent pipeline requires an integration test:

- Validate end-to-end behavior; inspect output directly (no process spawning)
- Use mocked LLM for deterministic responses
- Features that add new permission paths must include both an allow (happy path) and a deny/halt case
- A feature is not done until its integration test passes

## Planning & Workflow

### Commands

- `/generate-tasks #N` — break issue #N into concrete GitHub sub-issues in dependency order
- `/process-task-list` — work through a task list one sub-task at a time
- `/rectify` — scan for inconsistencies between documentation and actual codebase

### Issue Body Convention

```
## What
[One paragraph: what changes and what the system does differently after.]

## Why
[Motivation: what problem this solves or what capability it enables.]

## Scope
**In:** [Bullet list of what's included]
**Out:** [Bullet list of explicit exclusions]

## Key files
[Bullet list of src/ files most likely to change]

## Acceptance criteria
- [ ] [Verifiable condition]
- [ ] Integration test passes (`npm run test:integration`)
- [ ] CLAUDE.md updated if new source files or wiring changed

## Open questions
[Any unresolved design decisions; leave blank if none]
```

### Documentation Conventions

- **`docs/architecture/`** — intended design. Update when the design changes, not when implementation catches up.
- **`CLAUDE.md`** — honest current state of the code only. No aspirational content.

GitHub Issues is the source of truth for what's planned, in progress, and done. Do not maintain a roadmap doc. Backlog items get a `backlog` label, not a separate doc.
