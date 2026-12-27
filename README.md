<p align="center">
  <a href="https://github.com/norepfy/pi-buff"><img src="assets/pi-goal.svg" width="96" height="96" alt="pi-goal"></a>
</p>

<h1 align="center">pi-goal</h1>

<p align="center">
  <a href="README.zh.md">简体中文</a> · <a href="https://github.com/norepfy/pi-buff">pi-buff</a>
</p>

Give Pi one outcome in plain language. You can inspect or resume it on the current branch. The agent works toward it, checks the result against your latest instructions and fixes gaps it can address.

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
| `/goal` | Inspect the objective, current state or last stop on this branch |
| `/goal resume` | Resume the current branch's goal and show its original objective in the chat |
| `/goal clear` | Stop and forget the current goal without erasing history |
| **Esc** | Stop immediately; does not auto-resume |

**At most one goal per session.** Setting a new goal while one is queued or running asks whether to replace it. Enter or Esc keeps the original. Replacing leaves only the new goal. `/goal clear` leaves none; you can set another immediately.

**🎯 Queued** means the current goal will start after ordinary work finishes, not that several goals will run in order. Inspect it with `/goal` or cancel with `/goal clear` without interrupting unrelated work. Esc also stops Pi's current turn. Queued starts don't survive a session switch or restart.

Type `/goal ` to discover `resume` and `clear`, or complete a prefix such as `/goal re`. Other text is your objective.

**🎯 Goal** means the agent is working. You can correct the objective while it works or press **Esc** to stop. Pi runs its normal tool loop. When the agent returns its answer, pi-goal does not parse the reply or ask for another one. You can request any output format, including just JSON.

**The run can end without the goal being met.** The agent should finish everything it can do with your permission, then explain any remaining blocker and what it needs. The objective stays saved. Use `/goal resume` to work on it again, or `/goal clear` to forget it.

A review from `pi-peer` or a notification from `pi-wake` is ordinary input. The agent can act on it within the existing authorization. It does not restart the goal.

## Before you run

- **Run status isn't proof of completion.** `/goal` shows the objective and whether the run ended, was interrupted or encountered an error. Check the reply and the actual result for what was delivered or remains to be done.
- A run can involve many model requests and tool calls. These can incur costs. **Esc** stops the run without clearing the objective.

## What resume restores

`/goal resume` shows the original objective as edited on this branch. It starts a new run in Pi’s current context, not a replay of previous messages or permissions. A hidden or cleared objective cannot be resumed.

Pi manages conversation history. You can use its built-in compaction or another provider such as `pi-compact`, which also offers history lookup. What remains available after compaction depends on that provider. Missing context is not permission to repeat an action.
