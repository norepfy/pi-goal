<p align="center">
  <a href="https://github.com/norepfy/pi-buff"><img src="assets/pi-goal.svg" width="96" height="96" alt="pi-goal"></a>
</p>

<h1 align="center">pi-goal</h1>

<p align="center">
  <a href="README.zh.md">简体中文</a> · <a href="https://github.com/norepfy/pi-buff">pi-buff</a>
</p>

Give Pi a goal in plain language and let it keep working until it reports evidence or stops for a clear reason—without nudging it to continue.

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
| `/goal` | View the current branch's objective |
| `/goal resume` | Resume the current branch's objective |
| `/goal clear` | Stop and forget the current goal without erasing history |
| **Esc** | Stop immediately; does not auto-resume |

**One goal at a time.** When you enter `/goal <new objective>`, only an explicit replacement stops the running goal. Enter or Esc at the prompt keeps it. Alternatively, use `/goal clear` followed immediately by `/goal <new objective>` without confirmation or an extra Esc.

While **🎯 Goal** appears in the footer, you can send corrections. Only `/goal resume` or a new `/goal ...` starts it again after stopping.

## Before you run

- **Inactive doesn't mean done:** Automatic continuation has stopped. The agent may have reported a blocker, such as waiting for an external result. A background notification can start another turn without resuming the goal. Verify the actual result and use `/goal resume` if work remains.
- **Extra paid requests:** An unfinished answer can trigger up to eight continuations, stopping after one without tool activity. These are extra paid requests, not a limit on Pi's ordinary tool turns.

<details>
<summary>Recovery, limits, and oversized drafts</summary>

- **Recovery:** Replays only missing archived user messages in order, applying edits without clipping or relying on summaries. Larger replays can cost more per request.
- **Limits:** Serialized text must fit either 11,000 UTF-16 units or 48,000 UTF-8 bytes (each capped at `window/5`). Mid-run overflow stops.
- **Oversized draft:** Idle-TUI `/goal resume` (empty prompt) can draft the objective and all later user updates, oldest first. Shorten and submit to populate `/goal ...` in the main prompt; review and send to start fresh (**Esc** cancels). Changed safe drafts still over budget reopen with your edits (repeated unchanged submits exit). No partial drafts: hidden/missing starts, unsupported Lark/image, tabs, unsafe controls, or >128,000 UTF-16 units are ineligible.

</details>
