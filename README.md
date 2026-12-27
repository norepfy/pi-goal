<p align="center">
  <a href="https://github.com/norepfy/pi-buff"><img src="assets/pi-goal.svg" width="96" height="96" alt="pi-goal"></a>
</p>

<h1 align="center">pi-goal</h1>

<p align="center">
  <a href="README.zh.md">简体中文</a> · <a href="https://github.com/norepfy/pi-buff">pi-buff</a>
</p>

Give Pi an outcome in plain language. It keeps working, checks the result against your latest requirements, and tries to fix gaps without waiting for a “continue”.

```text
/goal Fix the failing tests and verify the fix
```

Reference a file when useful: `/goal Implement GOAL.md`.

## Install

```bash
pi install npm:pi-buff-goal
```

Or from Git: `pi install git:github.com/norepfy/pi-goal`. Use one source (`pibuff` uses Git); before switching, run `pi remove <old-source>` in its original scope.

Requires Pi 1.10+.

## Usage

| Command / Key | Action |
|---|---|
| `/goal <objective>` | Start a goal. If one is running, choose whether to replace it (default: keep it) |
| `/goal` | Inspect the objective, pending job or last stop on this branch |
| `/goal resume` | Resume the current branch's objective |
| `/goal clear` | Stop and forget the current goal without erasing history |
| **Esc** | Stop immediately; does not auto-resume |

**🎯 Queued** means ordinary work is still running. Submit `/goal <objective>` now; it starts once Pi is idle, as a separate task. `/goal` shows the queued objective. `/goal clear` cancels it without aborting unrelated work. Esc also stops Pi's current turn. Queued starts do not survive a session switch or restart.

**One goal at a time.** A running, waiting or queued goal is replaced only after confirmation. Enter or Esc at the prompt keeps it. Alternatively, use `/goal clear` followed immediately by `/goal <new objective>` without confirmation or an extra Esc.

Type `/goal ` to discover `resume` and `clear`, or complete a prefix such as `/goal re`. Other text is your objective.

**🎯 Goal** means working. **🎯 Checking** means the agent has been asked to check the whole outcome and repair omissions. The first report normally triggers a check. If a tool fails during that check, an unrelated success doesn't clear the failure. Pi can ask for another check; the extension never retries the action itself. You can correct the agent throughout. Use **Esc** for an immediate stop. Only an explicit resume or new goal restarts a stopped goal.

**🎯 Waiting** keeps the goal without polling the model. Ordinary goals need no background extension. To wait, the agent must choose a job that a provider in this session can deliver. `pi-peer` can bring back a local review; `pi-wake` can report `watch --background` jobs and wake-enabled `agent-delegation` submissions. Neither requires the other. Update `pi-goal` and the providers you use together. Any outstanding result from its original provider can reopen work; an unrelated notification cannot. You can ask for progress or use `/goal resume` to check early. **Delivery unconfirmed** means Pi may have dropped or deferred a queued result. Check the job and use `/goal resume` to continue without waiting on that delivery. The warning itself never starts work; the original result can still arrive. If a notification is lost, inspect the original job before retrying. Never assume an external action failed just because its reply is missing.

<details>
<summary>Connecting another background provider</summary>

Answer `pi.events.on("pi:background-jobs", ({ sessionId, event, add }) => …)` synchronously for your live session. On a successful `tool_execution_end`, call `add(source, id)` for each job you can deliver. On `message_start` with `event.message.role === "custom"`, report only the live results in that input. A queued input can arrive without starting a new turn. Use the same provider name and public job ID (1–96 ASCII letters, digits, `_` or `-`) both times. Never pass a secret receipt or the payload. The provider still sends the notification when idle; the query starts no work and grants no permissions.

If a live queued result remains unconfirmed after another run, its provider may emit `pi:background-job-unconfirmed` with `{sessionId, source, id}`. That advisory changes the matching wait display only. Do not replay a removed result or include any private content.

</details>

## Before you run

- **Reports aren't proof.** The same model checks its work. It can still miss a requirement or misjudge a blocker. `/goal` distinguishes reports, errors, interruptions and unverified stops. After reload, only historical signals are available; automatic execution and pending waits don't survive a session change.
- **No default check limit.** Pi keeps working toward the goal rather than stopping after a fixed number of checks. If it keeps reporting intermediate work without finishing or reporting a blocker, requests and charges can continue indefinitely. Press **Esc** to stop.
- **Optional limit:** Start Pi with `PI_GOAL_MAX_CHECKS=32 pi` to allow 32 automatic checks per goal start or explicit resume. Use `/goal` to see how many remain. Exhaustion stops the run without claiming success. Only pi-goal continuations count; a check can include many model requests and tool calls. This is not a spending cap.

<details>
<summary>Recovery, limits, and oversized drafts</summary>

- **Recovery:** Start fresh after upgrading from the old goal record format. After compaction, restores the objective and missing user updates in order, respecting edits and hidden messages. This includes messages sent during earlier goals that were still in context when this goal began, not earlier objectives or new permissions. A new goal does not retrieve already archived instructions or separately track idle conversation. Restate important constraints when starting fresh. Larger replays can cost more per request.
- **Limits:** Serialized text must fit either 11,000 UTF-16 units or 48,000 UTF-8 bytes (each capped at `window/5`). Mid-run overflow stops. If earlier goals' updates no longer fit, Pi won't offer a partial draft.
- **Oversized draft:** Idle-TUI `/goal resume` (empty prompt) can draft the objective and all later user updates, oldest first. Shorten and submit to populate `/goal ...` in the main prompt; review and send to start fresh (**Esc** cancels). Changed safe drafts still over budget reopen with your edits (repeated unchanged submits exit). No partial drafts: hidden/missing starts, external requests or images that cannot be replayed safely, tabs, unsafe controls, or >128,000 UTF-16 units are ineligible.

</details>
