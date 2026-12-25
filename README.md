# pi-goal

`pi install git:github.com/norepfy/pi-goal` · Pi 1.10+

- `/goal Fix the failing tests and verify the fix` starts immediately. Refer to a file if useful: `/goal Implement GOAL.md`.
- While **⚽ Goal** appears in the footer, you can send corrections. Press **Esc** to stop. View the current branch's objective with `/goal`; only `/goal resume` or a new goal starts it again. `/goal clear` forgets it on this branch without erasing history.
- **Recovery:** Replays only missing archived user messages in order, applying edits without clipping or relying on summaries; larger replays can cost more per request.
- **Limits:** Serialized text must fit either 11,000 UTF-16 units or 48,000 UTF-8 bytes (each capped at window/5); mid-run overflow stops.
- **Oversized draft:** Idle-TUI `/goal resume` (empty prompt) can draft the objective and all later user updates, oldest first. Shorten and submit to put `/goal ...` in the main prompt; review and send to start fresh (Esc cancels). Changed safe drafts still over budget reopen with your edits (repeated unchanged submits exit). No partial drafts: hidden/missing starts, unsupported Lark/image, tabs, unsafe controls, or >128,000 UTF-16 units are ineligible.

The agent reports evidence or explains why it stopped. Check the evidence: this is not an independent verifier. An unfinished answer can trigger up to eight continuations, stopping after one without tool activity. These are extra paid requests, not a limit on Pi's ordinary tool turns.
