# Planning Guide

Included from CLAUDE.md. Planning workflow and conventions for Claude Code sessions.

## Workflow Commands

`.claude/commands/`:
- `/generate-tasks #N` — Break issue #N into concrete GitHub sub-issues in dependency order; creates sub-issues via the GitHub MCP
- `/process-task-list` — Work through a task list one sub-task at a time
- `/rectify` — Scan for inconsistencies between documentation and actual codebase; print a summary report

## Issue Body Convention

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

## Documentation Conventions

- **`docs/architecture/`** — intended design. Update when the design changes, not when implementation catches up.
- **`CLAUDE.md`** — honest current state of the code only. No aspirational content.

GitHub Issues is the source of truth for what's planned and in progress. Future or deferred work gets a `backlog` label, not a separate doc.

## Session Start

Open issues are fetched automatically by the session-start hook. If the list looks stale or `GH_TOKEN` was not set, start a new session after adding the token to project environment settings.