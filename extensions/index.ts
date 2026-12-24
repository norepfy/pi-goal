import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const key = "pi-buff.goal";
const instructions = `Keep doing worthwhile work within authorization. Check every requirement against actual results, not plans. Later user instructions override earlier ones.
End with one plain line: Goal met: <evidence> or Goal stopped: <gap and why blocked or not worth continuing>.`;

function savedGoal(ctx: ExtensionContext) {
  const entry = ctx.sessionManager.getBranch().findLast(e => e.type === "custom" && e.customType === key);
  return entry?.type === "custom" && typeof entry.data === "string" ? entry.data : undefined;
}

export default function goal(pi: ExtensionAPI) {
  // Only the objective survives navigation. Permission to continue belongs to one Pi run.
  let run: { objective: string; checks: number; usedTools: boolean; reported: boolean } | undefined;

  pi.registerCommand("goal", {
    description: "Set or inspect a goal: /goal [objective | resume | clear] (Esc stops)",
    async handler(args, ctx) {
      const action = args.trim();
      const saved = savedGoal(ctx);
      if (!action) {
        ctx.ui.notify(saved
          ? `${run ? "Running · Esc to stop" : "Inactive · /goal resume"} · /goal clear\n${saved}`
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
      const objective = action === "resume" ? saved : action;
      if (!objective) {
        ctx.ui.notify("No goal to resume", "warning");
        return;
      }
      pi.sendMessage({ customType: key, content: objective, display: true }, { triggerTurn: true });
    },
  });

  pi.on("before_agent_start", (event, ctx) => {
    if (event.messageType !== "custom" || event.message.customType !== key) return;
    const objective = event.message.content;
    if (typeof objective !== "string") return;
    run = { objective, checks: 0, usedTools: false, reported: false };
    pi.appendEntry(key, objective);
    ctx.ui.setStatus(key, "Goal · Esc to stop");
  });

  pi.on("message_end", ({ message }) => {
    if (!run) return;
    if (message.role === "user") {
      const update = typeof message.content === "string" ? message.content :
        message.content.map(c => c.type === "text" ? c.text : "").join("\n");
      run.objective += "\n" + update;
      pi.appendEntry(key, run.objective);
    } else if (message.role === "toolResult") {
      run.usedTools = true;
    } else if (message.role === "assistant") {
      const answer = message.content.filter(c => c.type === "text").map(c => c.text).join("\n");
      run.reported = /\bGoal (met|stopped):[ \t]*\S/i.test(answer.trim().split("\n").at(-1) ?? "");
    }
  });

  // Keep the contract out of history and restore it even after full compaction.
  pi.on("context", ({ messages }) => {
    if (!run) return;
    const anchor = messages.findLastIndex(m => m.role === "user" || m.role === "custom" || m.role === "compactionSummary");
    const last = messages[anchor];
    const content = last?.role === "custom" && last.content === run.objective ? instructions : `${instructions}\nGoal:\n${run.objective}`;
    messages.splice(anchor + 1, 0, {
      role: "user", content, timestamp: Date.now(),
    });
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
        type: "custom_message", customType: key, content: "Goal checkpoint", display: false,
      }],
      continue: true,
    };
  });

  pi.on("agent_settled", (_, ctx) => {
    if (!run) return;
    run = undefined;
    ctx.ui.setStatus(key, undefined);
  });
}
