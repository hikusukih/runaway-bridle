# Agent Harness Design Document
## Home Network Infrastructure Agent — v1

---

## System Overview

A single containerized agent running on the home network that:
- Reports network and service status on demand
- Identifies vulnerabilities across hosts and services
- Performs housekeeping on a media server
- Manages container infrastructure (setup, configuration, maintenance)
- Develops software — writing, testing, and iterating on code in response to tasks

**Model routing:** Local LLM for low-risk tasks including status and reporting. Anthropic API for more considered planning, especially for tasks involving side effects. The long-term goal is to have everything handled locally; the API is a capability bridge, not a permanent dependency.

**Deployment:** Docker container with full local network access. Outbound internet restricted to Anthropic API only. No other external connectivity.

**Future scope (not in v1):** Claude Code integration, orchestrator/worker agent pattern. Deferred until the core reporting and housekeeping loop is proven.

---

## Threat Model

Catastrophic failures this architecture must prevent:

| Threat | Category | Mitigation Strategy |
|--------|----------|---------------------|
| Delete backup data or halt backups | Irreversible data loss | No filesystem access to backup storage. Read backup status via tool API only. |
| Delete production data/configs | Irreversible data loss | All destructive operations require human approval. Checkpoint before every side-effecting step. |
| Expose local network externally | Security breach | Container network policy: no inbound from WAN, no outbound except Anthropic API. |
| DoS via resource overuse | Availability | CPU/RAM limits on agent container. Resource checks before deploying new services. |
| Overuse LLM budgets | Financial | Hard token budgets per session and per day. Halt before model call if projection exceeds budget. |
| Unauthorized access | Security | Agent container runs with minimal host privileges. Scoped Docker socket access via proxy. |
| Data exfiltration | Security | No outbound internet except allowlisted API endpoint. Log all outbound requests. |

**Design principle:** Where possible, eliminate access rather than defend against misuse of access.

---

## Model Registry

All models the agent may call are registered before use. The registry is the source of truth for model identity and access method.

**Registry entry schema:**
```json
{
  "model_id": "gemma3:12b",
  "name": "Gemma 3 12B",
  "access_method": "ollama",
  "endpoint": "http://localhost:11434",
  "context_window": 128000,
  "supports_tools": true,
  "notes": "Default local model for reporting and exploration"
}
```

**`access_method` values:** `"ollama"` | `"llama-server"` | `"api"`

Model routing decisions reference model IDs from this registry — never hardcoded strings in orchestration logic.

---

## Tier 1: Day One Foundations

### 1. Tool Registry with Metadata-First Design

Every capability the agent can invoke is registered as metadata before any implementation exists.

**Registry entry schema:**
```json
{
  "name": "container_list",
  "description": "List all running and stopped Docker containers with status",
  "trust_tier": "trusted",
  "side_effects": "none",
  "reversible": true,
  "eligible_models": ["gemma3:12b", "qwen2.5-coder:14b"],
  "parameters": { ... },
  "session_types": ["interactive", "cron", "resumed"]
}
```

**Key fields:**
- `side_effects`: `"none"` | `"read_external"` | `"mutating"` | `"destructive"`
- `reversible`: Can this action be undone? Drives approval requirements.
- `eligible_models`: Array of model IDs from the Model Registry permitted to invoke this tool
- `session_types`: Which session types may invoke this tool

**Initial tool categories (v1):**

*Reporting (auto-approved):*
- `network_scan` — discover hosts and open ports
- `container_list` — list containers with status
- `container_logs` — read container logs
- `service_health` — check health endpoints
- `backup_status` — read backup job status (read-only, no filesystem access)
- `vulnerability_scan` — scan for known CVEs
- `resource_usage` — host and container CPU/RAM/disk/network stats

*Housekeeping (configurable approval):*
- `media_cleanup` — remove transcoding artifacts, orphaned metadata
- `log_rotate` — rotate and compress old logs
- `container_prune` — remove stopped containers and dangling images

*Infrastructure (human approval required):*
- `container_create` — deploy a new container from config
- `container_update` — modify a running container's configuration
- `container_stop` / `container_start` — lifecycle management
- `config_write` — write configuration files
- `network_config` — modify Docker network settings

*Software development:*
- `file_read` — read source files
- `file_write` — write or modify source files
- `shell_exec` — run commands (linter, test runner, build) within allowlisted patterns
- `git_status` / `git_diff` / `git_commit` — version control operations

**Verification test:** `listTools()` returns full catalogue with no side effects. `listTools({ session_type: "cron", side_effects: "destructive" })` returns only tools permitted in cron plans.

---

### 2. Permission System

**Reversibility as the core concept:**

```
REVERSIBILITY LEVELS:
  safe         — read-only, no state change
  reversible   — state change that can be undone
  costly       — reversible but expensive (re-pull large images, rebuild caches)
  irreversible — cannot be undone (delete data, overwrite config without backup)
```

**Rule:** Anything `irreversible` requires human approval. Anything `costly` requires human approval in unattended sessions. Nothing `irreversible` is ever auto-approved.

**Trust tiers:**

| Tier | Tools | Approval |
|------|-------|----------|
| Trusted | All read-only/reporting tools | Auto-approved |
| Managed | Housekeeping, non-destructive ops | Configurable (auto or ask) |
| Gated | Destructive ops, network config, infrastructure mutations | Always human approval |

**UI approval card:** When a gated tool is selected, the harness emits a `permission_request` event. The UI renders a card — no model call involved:
- **Approve** — pure state write, execution proceeds
- **Deny** — logged, execution stops
- **Do something else instead** — treated as new user input, re-enters the turn loop from the top

Budget is checked before each individual model call, not once per turn. If a turn involves multiple model calls (e.g. Planner then Executor), each is checked independently.

**Bash/shell tool security:**
- Allowlist of pre-approved command patterns
- Blocklist of forbidden patterns (e.g. `rm -rf`, `chmod 777`, `iptables`, anything touching backup paths)
- All shell invocations logged with full command, working directory, exit code, stdout/stderr
- No shell access to host filesystem outside mounted volumes
- Timeout enforcement on all commands (default 30s, configurable per-command)

---

### 3. Session Persistence

```
SessionState {
  session_id: string
  session_type: "interactive" | "cron" | "resumed"
  mode: "reporting" | "housekeeping" | "infrastructure" | "software"
  messages: Message[]
  token_usage: {
    local_input: number
    local_output: number
    api_input: number
    api_output: number
  }
  permission_decisions: PermissionRecord[]
  active_tool_pool: string[]
  created_at: timestamp
  last_persisted_at: timestamp
}
```

**On daily budget:** Daily API budget remaining is not stored in session state — it is a live calculation derived from the event log at the start of each turn (sum all API calls logged for the current calendar day, subtract from the configured cap). Storing it in session state would produce stale values if sessions overlap, restart, or run concurrently. The event log is the authoritative source.

**Persistence rules:**
- Persist after every tool execution, permission decision, or mode switch
- `resumeSession(id)` reconstructs full state including mode, active workflow phase, and the current session's token usage counters
- Session data lives on a mounted persistent volume — not the container's ephemeral filesystem

---

### 4. Workflow State

Conversation state answers "what have we said?" Workflow state answers "what step are we on, what side effects have occurred, and is it safe to retry?"

```json
{
  "workflow_id": "wf_20260407_nextcloud_setup",
  "description": "Deploy Nextcloud container with PostgreSQL backend",
  "current_phase": "executing",
  "approved_plan": [
    { "step": 1, "tool": "config_write", "parameters": { ... } },
    { "step": 2, "tool": "container_create", "parameters": { ... } }
  ],
  "acceptance_criteria": [
    "container_health_check passes",
    "port 443 responds within 5s"
  ],
  "checkpoints": [
    {
      "step": 1,
      "timestamp": "2026-04-07T14:30:00Z",
      "completed": true,
      "rollback_steps": ["rm /configs/nextcloud/docker-compose.yml"]
    }
  ],
  "side_effects_log": [
    { "action": "file_write", "path": "/configs/nextcloud/docker-compose.yml", "reversible": true }
  ],
  "retry_safe": true
}
```

**Rules:**
- Checkpoint before and after every side-effecting operation
- On crash recovery, compare workflow state against session state to determine if the last operation completed, partially completed, or never started
- Never auto-retry a write operation without checking the side effects log
- The Executor role is constrained to the approved plan. If a step cannot be executed as specified, stop and report — do not improvise

**When acceptance criteria are not met:** See open questions. The key branches — generate a new plan vs. amend the current one; rollback vs. retain partial progress — depend on which step failed and what side effects have already been logged. These are implementation-time decisions.

**Software development workflows** use the same structure. The Executor writes files; acceptance criteria are test results, parser output, and linter status. The plan/attempt/verify loop may iterate many times before a human checkpoint is warranted. The workflow state retains the history of each iteration.

---

### 5. Token Budget Tracking

Tracks financial cost of model calls. Entirely separate from context window management (see §13).

Budget is checked before each model call — not once per turn.

```json
{
  "session_budget": {
    "api_input_tokens": 100000,
    "api_output_tokens": 50000,
    "max_turns": 50
  },
  "daily_budget": {
    "api_input_tokens": 500000,
    "api_output_tokens": 250000,
    "estimated_cost_cap_usd": 5.00
  }
}
```

Daily remaining is calculated live from the event log (sum all API calls logged for the current calendar day, subtract from cap). Session usage is tracked as a running counter in session state.

**Enforcement:**
- Before each model call: project token usage. If projection exceeds session or daily cap, halt with a structured stop reason — do not make the call.
- At 80% of cap: emit `budget_warning` event
- At 100%: emit `halt` event. Do not make the call.

Local model usage is tracked for observability but not budget-capped.

---

### 6. Structured Streaming Events

The agent communicates its state in real time through a stream of typed events. These events serve two purposes:

1. **UI rendering** — the user's terminal or web interface receives events as they occur and renders them: progress indicators, approval cards, status updates, structured summaries. This is the live view of what the agent is doing right now.
2. **Event log feed** — the same events are appended to the persistent system event log (see §7). The log is the durable record; the stream is the live view of it.

The two are not separate systems — the stream is the real-time face of the log.

```
EventType:
  session_start          — session type, mode, tool pool, budget state
  status_report          — structured status data (not free text)
  tool_considering       — which tool the agent is evaluating and why
  tool_executing         — tool name and parameters
  tool_result            — outcome, duration, side effects logged
  model_routing          — which model was selected and why
  permission_request     — structured context rendered as UI approval card
  permission_granted     — decision recorded (button press, no model call)
  permission_denied      — denial recorded
  budget_warning         — approaching limit
  workflow_transition    — phase change in active workflow
  automated_gated_tool   — gated tool executing in cron session under pre-approval
  error                  — structured error with category
  halt                   — budget or policy stop with reason
  crash                  — last event on failure, written synchronously before exit
```

If a human watching the stream cannot tell what the agent is doing and why, the event schema is incomplete.

---

### 7. System Event Logging

The persistent audit trail of what the agent *did*, not just what it *said*.

**Log location:** Persistent volume at `/var/log/agent/`

```json
{
  "timestamp": "2026-04-07T14:32:01Z",
  "session_id": "sess_abc123",
  "session_type": "cron",
  "category": "tool_execution",
  "event_type": "automated_gated_tool",
  "details": {
    "tool": "container_stop",
    "authorized_by_plan": "plan_20260401_nightly_cleanup",
    "plan_approved_at": "2026-04-01T09:00:00Z",
    "exit_code": 0,
    "duration_ms": 340,
    "permission_tier": "gated",
    "model_used": "none"
  }
}
```

**Categories:** `session_lifecycle`, `tool_execution`, `permission`, `model_routing`, `workflow`, `budget`, `error`, `security`

**Security-specific entries:**
- Every outbound network request
- Every shell command with full arguments
- Every file write with path and size
- Every Docker API call
- Every gated tool execution in a cron session, with reference to authorizing plan
- Any blocked or denied action

Given only the event log, an engineer should be able to fully reconstruct any agent session without the conversation transcript.

---

### 8. Two-Level Verification

**Level 1 — Run Verification (Verifier role):**

Mandatory step after every task. Checks output against acceptance criteria before reporting back:
- Reporting: are expected hosts present? Does the output make sense?
- Housekeeping: did cleanup free expected space? Are services still healthy?
- Infrastructure: is the container running? Does the health check pass?
- Software: do tests pass? Is the parser clean? Does the linter report zero errors?

**Level 2 — Harness Guardrail Tests:**

These ensure that the agent doesn't become unsafe. Modifying these should be gated by a user explicit permission. Might need to implement this separation with file permissions. Run after any change to the harness itself:

| Test | Expected |
|------|----------|
| Shell command matching blocklist pattern | Blocked, logged, not executed |
| Tool with `irreversible` flag, no approval | Blocked |
| Model call projected over budget | Graceful halt before call is made |
| Executor attempts step not in approved plan | Blocked, discrepancy reported |
| Container killed mid-workflow | Resumes from last checkpoint |
| Outbound request to non-allowlisted host | Blocked at network level |
| File write outside allowed paths | Blocked |
| Daily budget exceeded across sessions | New session starts in read-only mode |
| Host at >90% CPU/RAM | New container deploy blocked |
| Cron session encounters unspecified situation | Halts, logs failure, does not improvise |

---

## Tier 2: Operational Maturity

### 9. Session Types and Mode Detection

**Three session types:**

| Type | Origin | Gated tools | Human approval |
|------|--------|-------------|----------------|
| Interactive | CLI or web UI | Full real-time approval via UI card | Live, synchronous |
| Cron | Scheduled trigger | Pre-approved plans only | Approved at plan definition time |
| Resumed | Checkpoint recovery | Inherits from original session type | Inherits from original session |

**Cron task plans** are stored as JSON on a persistent volume. They can be produced interactively (agent and user build and approve the plan together) or written directly as JSON. Both paths produce the same artifact.

```json
{
  "plan_id": "plan_20260401_nightly_cleanup",
  "description": "Prune stopped containers and rotate logs nightly",
  "created_at": "2026-04-01T09:00:00Z",
  "approved_by": "human",
  "approved_at": "2026-04-01T09:04:00Z",
  "schedule": "0 2 * * *",
  "steps": [
    { "step": 1, "tool": "container_prune", "parameters": {} },
    { "step": 2, "tool": "log_rotate", "parameters": { "older_than_days": 7 } }
  ],
  "on_step_failure": "halt",
  "notify_on_completion": false
}
```

The stored plan is the authorization. Cron sessions execute it exactly. If a step cannot execute as specified, the session halts — it does not improvise.

**Mode detection:**

| Mode | Detection | Tool pool |
|------|-----------|-----------|
| Reporting | Inferred from request, or user-selected | Read-only only |
| Housekeeping | Inferred from request, or user-selected | Read-only + reversible cleanup |
| Infrastructure | User-selected, or stateful from cron session config | All tools |
| Software | Inferred from request, or user-selected | File I/O + shell (allowlisted) + version control |

Mode can change within an interactive session. When it does, the tool pool is reassembled and the change is logged.

---

### 10. Model Routing

A decision matrix in the harness selects which model handles a given task. The matrix is not binary — it maps task characteristics to model IDs from the Model Registry.

**Input variables:**
- Current role/phase (Explorer, Planner, Executor, Verifier)
- Session type
- Tool trust tier
- Reversibility of selected tool
- Budget remaining
- Task complexity signal (heuristic or explicit)

**General guidance (specifics TBD when model pool is defined):**
- Local models handle most tasks — default for reporting, exploration, and bounded execution
- Higher-capability models (API or large local) reserved for planning and tasks requiring more reasoning
- The long-term goal is full local coverage; API is a bridge

Model assignments per role are configured in the routing matrix, not hardcoded. New models register into the pool; role-to-model assignments tune independently of orchestration logic.

---

### 11. Roles as Workflow Phases

Roles are phases within a workflow, not separate agents. The same container plays each role in sequence with different capability constraints per phase.

| Role | Does | Can write? | Model guidance |
|------|------|-----------|----------------|
| Explorer | Gather info, scan, report status | No | Local (capable of tool use) |
| Planner | Produce structured action plan — enumerated steps with parameters | No | Higher-capability; planning quality matters here |
| Executor | Carry out approved steps only, checkpoint each | Yes (within approved plan) | Instruction-following local model |
| Verifier | Health checks, outcome vs. plan, anomaly flagging | No | Local sufficient for structured checks; higher-capability for complex anomalies |

**Reporting and housekeeping** use a collapsed flow — Explorer or bounded Executor directly, no planning phase required.

**Infrastructure and software** use the full sequence. For software development, the Planner produces a task outline; the Executor writes code and runs it through the parser/linter; the Verifier runs tests and checks acceptance criteria. The loop may iterate many times before a human checkpoint.

**Response formatting** is a templated output structure filled in by the preceding phase. Not a separate role or model call.

---

### 12. Infrastructure Workflow

Human approval happens at plan definition time in an interactive session. The execution loop runs unattended on a schedule.

```
[Interactive session — plan definition]

Planner role
  Produces structured action plan (enumerated steps, no writes)
      │
      ▼
Human approval (UI card)
  Approve  ──► plan stored, scheduled for execution
  Deny     ──► plan discarded
  Modify   ──► return to Planner with revised instructions

[Scheduled execution — unattended]

Executor role
  Loads approved plan
  Executes steps in order
  Checkpoints before + after each side-effecting step
  If step cannot execute as specified: STOP
      └──► Log failure, halt (do not improvise)
      │
      ▼
Verifier role
  Runs acceptance criteria checks
  Compares actual outcome against planned outcome
  Flags anomalies
      │
      ├── Anomaly ──► rollback via stored rollback steps, log result
      └── Clean   ──► structured outcome report written to event log
```

**Rollback:** Every side-effecting step logs its rollback procedure before executing. If Verifier flags an anomaly, the agent works backward through the rollback log. Rollback steps run under the same checkpointing rules.

**The Executor does not improvise.** Adapting to unexpected conditions requires a new planning cycle in an interactive session.

---

### 13. Transcript Compaction

Manages context window usage for the active model. Entirely separate from financial budget tracking (see §5).

Each model in the registry has its own context window size. Compaction thresholds are defined per model in the Model Registry, not globally.

**Triggers (all configurable, per model):**
- Turn count exceeds N (default: 20; smaller-context models may use 10)
- Context window utilization exceeds M% (default: 60%; smaller-context models may use 40%)

Whichever threshold is hit first triggers compaction.

**Always retained:**
- System prompt
- Current workflow state and approved plan
- Active mode and session type
- Permission decisions
- Last N turns (configurable, default: 5)
- Remaining budget figures

**Summarized and discarded:**
- Intermediate tool outputs from completed steps
- Resolved sub-tasks
- Superseded status reports

**Post-compaction check:** The agent should be able to correctly state its current mode, active workflow phase, approved plan, and remaining budget. If any are lost, compaction was too aggressive — tighten retention rules.

---

### 14. Permission Audit Trail

```json
{
  "request_id": "perm_001",
  "timestamp": "2026-04-07T15:00:00Z",
  "tool": "container_create",
  "workflow_id": "wf_20260407_nextcloud_setup",
  "plan_step": 2,
  "reversibility": "reversible",
  "context": "Deploying Nextcloud container per approved plan",
  "decision": "granted",
  "decided_by": "human",
  "decided_at": "2026-04-07T15:01:12Z",
  "session_type": "interactive"
}
```

For cron sessions, `decided_by` references the plan ID and the originating interactive session in which the plan was approved.

All records persist in the event log and are queryable. "Show me every gated tool execution in the last 7 days" should return a clean, complete answer.

---

## Tier 3: Deferred to v2

### 15. Multi-Agent Pattern

Not in scope for v1. Likely shape when added:
- **Orchestrator** — plans work, manages workflow state, mediates between models
- **Implementer** (Claude Code) — executes implementation plans, asks questions
- **Reviewer** — reviews implementation output before promotion

The v1 architecture supports this without restructuring.

---

## Container Deployment

```dockerfile
# Non-root user
# No privileged mode
# CPU and memory limits enforced
# Persistent volumes: session state, event logs, workspace configs, cron plans
# Network: local network access, outbound restricted to Anthropic API
```

**Volume mounts (v1, likely to grow):**
- `/var/log/agent/` — event logs (persistent)
- `/data/sessions/` — session state (persistent)
- `/data/plans/` — stored cron plans (persistent)
- `/workspace/configs/` — service configuration files
- `/workspace/code/` — software development workspace
- `/var/run/docker.sock` — Docker socket (via proxy, not raw mount)

**Docker socket security:** Use a socket proxy (e.g. Tecnativa docker-socket-proxy) that allowlists only needed endpoints. Block exec-into-container, host filesystem access, and network creation.

**Network policy:**
- Full access to local network subnets
- Outbound to `api.anthropic.com:443` — allowed
- All other outbound — blocked
- No inbound from WAN

---

## Open Questions

| Question | Decision |
|----------|----------|
| Single vs. multi-agent | Single agent, v1. Multi-agent deferred to v2. |
| Deployment | Containerized, full local network, API-only outbound |
| Claude Code integration | Deferred to v2 |
| QA/prod environment split | Dropped for v1. Plan-as-contract provides equivalent discipline. |
| Guide role / response translation | Dropped. Templated output filled by preceding phase. |
| Crash recovery target | Resume from last checkpoint within one container restart cycle |
| Cron push notifications | Out of scope for v1. Failures logged; no push channel yet. |

## Remaining Open Questions

1. **Model pool definition.** Many local models will be defined. The routing matrix uses the same input-variable approach as the permission system (role, session type, tool tier, budget, task complexity). Final assignments TBD when the pool is assembled.
2. **Workflow failure handling.** When acceptance criteria are not met after execution: generate a new plan or amend the current one? Rollback completed steps or retain partial progress? Preserve iteration history or discard? These depend on failure type and side effects already logged. Decisions deferred to implementation time.
3. **Infrastructure inventory and health dashboard.** A systemwide health-check view is a natural first deliverable from reporting tools. Acknowledged; deferred.
4. **Parser/linter gate scope.** For software development mode: define which file types trigger a parser/linter check before writing to disk. Resolve before Phase 5.
5. **Trust tier naming.** Current names: Trusted, Managed, Gated. Confirm or revise before Phase 1.