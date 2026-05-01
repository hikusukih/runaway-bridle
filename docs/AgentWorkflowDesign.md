# Agent Workflow Design
## Home Network Infrastructure Agent — v1

---

## Overview

This document describes the turn-level and session-level flow of the agent. It is a companion to the Agent Harness Design Document, which covers the underlying primitives (tool registry, permission system, session persistence, etc.). This document covers how those primitives are composed into actual agent behavior.

---

## Single-Turn Flow

What happens from user input to streamed response, within one turn.

```
User input
    │
    ▼
Budget check (deterministic math, no LLM)
    │ over budget ──► Halt (structured stop event)
    │
    ▼
Model routing
    ├── Read-only task ──► Local LLM
    └── Side-effecting task ──► Anthropic API
    │
    ▼
Tool selection (from assembled pool for this mode/session type)
    │
    ▼
Permission check (reversibility · trust tier · session type)
    ├── Irreversible, no approval path ──► Blocked + logged
    ├── Auto-approved (builtin tier) ──► skip to execution
    └── Gated tool ──► UI approval card (see below)
    │
    ▼
Tool execution
    │  (checkpoint before + after every side-effecting operation)
    │  (session state + event log persisted)
    │
    ▼
Self-verification
    │  (services healthy? output plausible?)
    │
    ▼
Streamed response (typed events + structured summary)
```

### Budget check

Pure deterministic math in the harness — no model involved.

- Tokenize the outgoing prompt locally (before sending) to get an accurate input count.
- Use `max_tokens` as the ceiling for output budget projection.
- Compare projected totals against session and daily caps.
- At 80%: emit `budget_warning` event.
- At 95%: trigger transcript compaction, emit warning again.
- At 100%: emit `halt` event with structured stop reason. Do not make the API call.
- After a call completes, update counters with actual output tokens.
- Daily budget state persists across session restarts.

### UI approval card

When a gated tool is selected, the agent emits a `permission_request` event with structured context (tool name, parameters, reversibility class, workflow context). The UI renders this as a card with three options:

- **Approve** — pure state write, no LLM call. Execution proceeds.
- **Deny** — logged, execution stops.
- **Do something else instead** — treated as new user input, re-enters the loop from the top.

No model is involved in handling Approve or Deny. The "Do something else instead" path is the only one that starts a new LLM turn.

---

## Session Types

Three origins for a session, with different behavior profiles.

### Interactive

User-initiated via CLI or web UI. Full capability access subject to normal permission rules. All gated tools require real-time human approval via the UI card. The user interacts with a single interface throughout — there is no separate interface per role or phase.

### Cron / Scheduled

No interactive user present. Cron sessions run pre-approved plans only.

**How cron tasks are defined:**
A cron task is created in an interactive session. The user works with the agent to define the task, which produces a structured plan (enumerated tool calls with parameters). The user approves that plan before it is stored. The stored plan is the authorization — when the cron session runs, it executes exactly the approved plan and nothing else.

**Gated tools in cron sessions:** If a stored plan includes tools that would normally require real-time approval, those tools may run unattended because the plan was pre-approved. Every such execution is flagged in the event log as `automated_use_of_gated_tool`. The log entry includes the plan ID that authorized it and the timestamp of the original human approval. Cron sessions cannot improvise beyond their stored plan — if a step cannot be executed as specified, the session halts and queues a notification rather than adapting.

**Improvisation:** Not permitted. Cron sessions do not call the Anthropic API for reasoning. They execute stored plans and log results.

### Resumed

A session that was interrupted (container restart, crash, manual stop) and is resuming from a persisted checkpoint. Behavior is identical to the original session type (interactive or cron). The session reconstructs its state — mode, active workflow phase, remaining budgets, active tool pool — from the checkpoint before continuing.

---

## Mode Detection and Tool Pool Assembly

At session start, the agent determines its operating mode. This drives which tools are assembled into the active pool.

| Mode | Detection | Tool pool | Model |
|------|-----------|-----------|-------|
| Reporting | Inferred from request, or user-selected | Read-only tools only | Local LLM |
| Housekeeping | Inferred from request, or user-selected | Read-only + reversible cleanup tools | Local LLM |
| Infrastructure | User-selected, or inferred for cron sessions from session config | All tools (read + mutating) | API for mutations, local for reads |

Mode can change within a session. When it does, the tool pool is reassembled and the change is logged.

The model sees only the assembled pool for its current mode — not the full tool registry. This reduces context noise and narrows the scope of what the agent can do in any given session.

---

## Roles as Workflow Phases

Roles are not separate agents or processes. They are phases within a workflow, each with different tool access and behavioral constraints. The same agent container plays each role in sequence.

| Role | What it does | Can write? | Can read? | Model |
|------|-------------|-----------|-----------|-------|
| Explorer | Gather information, scan network, report status | No | Yes | Local LLM |
| Planner | Propose action plan — enumerated steps with parameters | No | Yes | API |
| Executor | Carry out approved actions, one checkpoint per step | Yes (within approved plan) | Yes | API |
| Verifier | Check outcomes, run health checks, flag anomalies | No | Yes | Local LLM or API |

The Guide role (translating agent output to plain language for the user) is not a separate step or model call. It is a templated response structure that the preceding phase fills out as part of its output. No additional model call, no additional latency.

**Reporting and housekeeping** sessions use a collapsed flow — Explorer or Executor role directly, no planning phase needed, because reversibility is guaranteed by tool pool constraints.

**Infrastructure** sessions use the full role sequence (see below).

---

## Infrastructure Workflow

Multi-phase workflow for tasks involving mutating operations on live services.

```
planned
    │
    ▼
Planner role
  - Produces structured action plan
  - Enumerated tool calls with parameters
  - No writes
    │
    ▼
Human approval (UI card)
  - Approve plan ──► Executor is now constrained to exactly this plan
  - Deny ──► workflow ends
  - Modify ──► back to Planner with new instructions
    │
    ▼
Executor role
  - Executes only the approved steps, in order
  - Checkpoints before and after each side-effecting operation
  - If a step cannot be executed as specified: STOP
      └──► Report discrepancy, return to Planner (do not improvise)
    │
    ▼
Verifier role
  - Health checks on affected services
  - Compares actual outcome against planned outcome
  - Flags any anomalies
    │
    ├── Anomaly detected ──► rollback using stored rollback steps, report
    └── Clean ──► structured outcome report
```

**The Executor does not improvise.** If the situation it encounters differs from what the Planner described, it stops and reports. The plan is the contract. Adapting to unexpected conditions requires a new planning cycle, not silent deviation.

**Rollback:** Every side-effecting step in the Executor phase logs its rollback procedure before executing. If the Verifier flags an anomaly, the agent works backward through the rollback log. Rollback steps are themselves executed by the Executor role and subject to the same checkpointing.

---

## Transcript Compaction

Triggered at a configurable turn count (default: 20) or context threshold (default: 60% of model context window). All thresholds are configurable — the defaults are starting points to be tuned per model. For smaller-context local models, tighter defaults apply (e.g. 10 turns / 40%).

**Always retained:**
- System prompt
- Current workflow state summary
- Active mode and session type
- Last 5 turns
- All permission decisions
- Active workflow phase and approved plan
- Remaining budget figures

**Summarized and discarded:**
- Intermediate tool outputs from completed steps
- Resolved sub-tasks
- Superseded status reports

**Post-compaction check:** The agent must be able to correctly state its current mode, active workflow phase, remaining budget, and what it was doing before compaction. If any of these are lost, compaction was too aggressive — tighten the retention rules.

---

## Persistence and Notifications

Session state and the event log are written to persistent volumes after every tool execution, permission decision, or environment switch. State survives container restarts. Daily budget counters survive session boundaries.

**Notification sink:** The `permission_request` event and any `halt` event write to whatever UI channels are configured. In v1: CLI output and web UI. Additional channels (webhooks, push notifications) are additive sinks on the event log — adding a channel requires no changes to agent logic.

---

## Open Questions

1. **Which local LLM?** Determines context window size (compaction thresholds), native function-calling support, and whether structured output needs parsing.
2. **Notification delivery for interactive approval?** The UI card covers CLI and web UI. Does the cron case need a push channel for the halt/queue notification?
3. **Media server housekeeping specifics?** Determines the initial housekeeping tool set (transcoding artifact cleanup, library scanning, metadata repair, etc.).
4. **Existing infrastructure inventory?** The agent's initial reporting tools should cover what's already running.
5. **Code execution: parser/linter gate?** If the agent writes scripts or config files, running them through a parser before writing to disk is low-overhead and catches obvious errors. Define which file types warrant this check.