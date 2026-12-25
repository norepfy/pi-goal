# pi-goal

`pi install git:github.com/norepfy/pi-goal` · Pi 1.10+

- `/goal Fix the failing tests and verify the fix` starts immediately. Refer to a file if useful: `/goal Implement GOAL.md`.
- While **⚽ Goal** appears in the footer, you can send corrections. Press **Esc** to stop. View the current branch's objective with `/goal`; only `/goal resume` or a new goal starts it again. `/goal clear` forgets it on this branch without erasing history.
- After edits or compaction, pi-goal uses the visible goal start and replays only missing archived user messages in order without clipping. It does not rely on compaction summaries, and will refuse to resume or stop a running goal when reliable recovery isn't possible (missing or hidden start, oversized input, or unsupported archived image or Lark input)—start a new goal with `/goal <objective>`.

The agent reports evidence or explains why it stopped. Check the evidence: this is not an independent verifier. An unfinished answer can trigger up to eight continuations, stopping after one without tool activity. These are extra paid requests, not a limit on Pi's ordinary tool turns.
