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

**One goal at a time.** When you enter `/goal <new objective>`, only an explicit replacement stops the running goal. Enter or Esc at the prompt keeps it. Alternatively, use `/goal clear` followed immediately by `/goal <new objective>` without confirmation or an extra Esc.

Type `/goal ` to discover `resume` and `clear`, or complete a prefix such as `/goal re`. Other text is your objective.

**🎯 Goal** means working. **🎯 Checking** means the agent has been asked to check the whole outcome and repair omissions. The first report normally triggers a check. If a tool fails during that check, an unrelated success doesn't clear the failure. Pi can ask for another check; the extension never retries the action itself. You can correct the agent throughout. Use **Esc** for an immediate stop. Only an explicit resume or new goal restarts a stopped goal.

**🎯 Waiting** keeps the goal while a required background job runs, without polling the model. With `pi-wake` listening in this session, the agent can wait on a job started with `pi-wake watch --background` or a wake-enabled `agent-delegation` submission. It needs a matching launch receipt and must choose to wait. A matching notification in the same live session reopens work; an unrelated notification does not. You can ask for progress or use `/goal resume` to check early. If a notification is lost, inspect the original job before retrying. Never assume an external action failed just because its reply is missing.

## Before you run

- **Reports aren't proof.** The same model checks its work. It can still miss a requirement or misjudge a blocker. `/goal` distinguishes reports, errors, interruptions and unverified stops. After reload, only historical signals are available; automatic execution and pending waits don't survive a session change.
- **Automatic checks:** Each start or explicit `/goal resume` allows **16 extra continuations** by default. Run `PI_GOAL_MAX_CHECKS=32 pi` to choose a different positive integer. Use `/goal` to see how many remain. When another check is needed but none remain, Pi stops without claiming success. Review the work before resuming.
- **What counts:** Only a continuation requested by pi-goal spends one check. A correct answer normally gets a check too. A blocker can get one further check against visible evidence. Identical tool output doesn't stop a run early; changing logs, corrections and wake notifications don't refill it. An unfinished text-only answer can continue up to the same limit.
- **Cost:** One check can include many model requests and tool calls. This is not a token, time or spending cap. Pi's own tool turns, retries and incoming messages don't consume checks.

<details>
<summary>Recovery, limits, and oversized drafts</summary>

- **Recovery:** After compaction, restores the objective and missing user updates in order, respecting edits and hidden messages. This includes messages sent during earlier goals that were still in context when this goal began, not earlier objectives or new permissions. A new goal does not retrieve already archived instructions or separately track idle conversation. Restate important constraints when starting fresh. Larger replays can cost more per request.
- **Limits:** Serialized text must fit either 11,000 UTF-16 units or 48,000 UTF-8 bytes (each capped at `window/5`). Mid-run overflow stops. If earlier goals' updates no longer fit, Pi won't offer a partial draft.
- **Oversized draft:** Idle-TUI `/goal resume` (empty prompt) can draft the objective and all later user updates, oldest first. Shorten and submit to populate `/goal ...` in the main prompt; review and send to start fresh (**Esc** cancels). Changed safe drafts still over budget reopen with your edits (repeated unchanged submits exit). No partial drafts: hidden/missing starts, unsupported Lark/image, tabs, unsafe controls, or >128,000 UTF-16 units are ineligible.

</details>
