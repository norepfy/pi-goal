import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const key = "goal";
const instructions = `Continue worthwhile authorized work. Follow later user changes. Finish with Goal met: <evidence> or Goal stopped: <gap and reason>.`;

function savedGoal(ctx: ExtensionContext) {
  const branch = ctx.sessionManager.getBranch();
  const start = branch.findLastIndex(e => e.type === "custom" && e.customType === key);
  const entry = branch[start];
  if (entry?.type !== "custom" || typeof entry.data !== "string") return;
  const later = branch.slice(start + 1).flatMap(e => {
    if (e.type !== "message" || e.message.role !== "user") return [];
    const text = e.message.content;
    return typeof text === "string" ? [text] : text.flatMap(c => c.type === "text" ? [c.text] : []);
  });
  return { objective: entry.data, later };
}

export default function goal(pi: ExtensionAPI) {
  // Only the objective survives navigation. Permission to continue belongs to one Pi run.
  let run: { checks: number; usedTools: boolean; reported: boolean } | undefined;

  pi.registerCommand(key, {
    description: "Set or inspect a goal: /goal [objective | resume | clear] (Esc stops)",
    async handler(args, ctx) {
      const action = args.trim();
      const saved = savedGoal(ctx);
      if (!action) {
        ctx.ui.notify(saved
          ? `${run ? "Running · Esc to stop" : "Inactive · /goal resume"} · /goal clear\n${saved.objective}`
          : "Set a goal with /goal <objective>", "info");
        return;
      }
      if (action === "clear") {
        if (run) ctx.abort();
        pi.appendEntry(key, null);
        ctx.ui.notify("Goal cleared", "info");
        return;
      }
      if (!ctx.isIdle()) {
        ctx.ui.notify("Steer with a message, or press Esc before setting a new goal.", "warning");
        return;
      }
      const resume = action === "resume";
      if (resume && !saved) {
        ctx.ui.notify("No goal to resume", "warning");
        return;
      }
      if (!resume) pi.appendEntry(key, action);
      run = { checks: 0, usedTools: false, reported: false };
      ctx.ui.setStatus(key, "⚽ Goal · Esc to stop");
      pi.sendMessage({
        customType: key,
        details: resume ? "resume" : "start",
        content: resume ? "Resume the goal." : action,
        display: true,
      }, { triggerTurn: true });
      await ctx.waitForIdle();
    },
  });

  pi.on("message_end", ({ message }) => {
    if (!run) return;
    if (message.role === "toolResult") {
      run.usedTools = true;
    } else if (message.role === "assistant") {
      const answer = message.content.filter(c => c.type === "text").map(c => c.text).join("\n");
      run.reported = /\bGoal (met|stopped):\s*\S/i.test(answer);
    }
  });

  // Keep the contract out of history and restore it even after full compaction.
  pi.on("context", ({ messages }, ctx) => {
    if (!run) return;
    // Never reissue the old objective as a newer command than the user's corrections.
    if (!messages.some(m => m.role === "custom" && m.customType === key && m.details === "start")) {
      const saved = savedGoal(ctx);
      if (saved) messages.unshift({
        role: "user", content: "Earlier goal and later user history: " + JSON.stringify(saved), timestamp: 0,
      });
    }
    const anchor = messages.findLastIndex(m => m.role === "user" || m.role === "custom" || m.role === "compactionSummary");
    messages.splice(anchor + 1, 0, { role: "user", content: instructions, timestamp: Date.now() });
    return { messages };
  });

  pi.on("agent_before_settle", (event, ctx) => {
    if (!run || run.reported || event.outcome !== "completed" || event.continue) return;
    if (run.checks >= 8 || (run.checks > 0 && !run.usedTools)) {
      ctx.ui.notify("Goal unverified: continuation limit or no tool activity. Inspect with /goal.", "warning");
      return;
    }
    run.checks++;
    run.usedTools = false;
    return {
      entries: [...event.entries, {
        type: "custom_message", customType: key + ".checkpoint", content: "Goal checkpoint", display: false,
      }],
      continue: true,
    };
  });

  // During auto-compaction Pi routes Esc to abortCompaction rather than abort.
  pi.on("session_before_compact", ({ signal }, ctx) => {
    if (run) signal.addEventListener("abort", () => ctx.abort(), { once: true });
  });

  pi.on("agent_settled", (_, ctx) => {
    if (!run) return;
    run = undefined;
    ctx.ui.setStatus(key, undefined);
  });
}
