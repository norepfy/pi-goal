import type { ContextEditEntry, ContextEditableContent, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const key = "goal";
const instructions = `Continue worthwhile authorized work. Follow later user changes. Finish with Goal met: <evidence> or Goal stopped: <gap and reason>.`;

const unavailable = "Cannot reliably restore this goal and its later updates. Start a new goal with /goal <objective>.";

const legacyUnits = 11_000;
const maxDraft = 128_000;

type SavedGoal =
  | { objective: string; replay?: string; blocked?: false }
  | { blocked: true; objective?: string; draft?: () => string | undefined };

// A per-request cost guard, not an estimate of free tokens. Usage is unknown
// just after a cut, and on later turns it may already include this replay.
function replayBudget(model: ExtensionContext["model"]) {
  const window = model?.contextWindow;
  const bytes = window === undefined ? legacyUnits : Math.min(48_000, Math.floor(window / 5));
  return { bytes, units: Math.min(legacyUnits, bytes) };
}

function serialize(objective: string, later: string[], budget: ReturnType<typeof replayBudget>) {
  const replay = "Earlier goal and later user history: " + JSON.stringify({ objective, later });
  // Keep the old allowance for multibyte text. Only expand it for inputs
  // whose entire UTF-8 representation (including escaping) fits.
  if (replay.length <= budget.units || Buffer.byteLength(replay) <= budget.bytes) return replay;
}

// The state entry marks a branch boundary, not a fallback for the editable
// start message. Navigating to a start can leave only its marker on the branch.
function savedGoal({ sessionManager, model }: ExtensionContext): SavedGoal | undefined {
  const branch = sessionManager.getBranch();
  const marker = branch.findLastIndex(e => e.type === "custom" && e.customType === key);
  const state = branch[marker];
  if (state?.type !== "custom" || typeof state.data !== "string") return;
  const start = branch.findLastIndex(e => e.type === "custom_message" && e.customType === key && e.details === "start");
  const entry = branch[start];
  if (start <= marker || entry.type !== "custom_message" || entry.content !== state.data) return { blocked: true };

  // Pi's active projection omits the archived prefix, including its edits.
  const edits = new Map<string, ContextEditEntry>();
  for (let i = start + 1; i < branch.length; i++) {
    const e = branch[i];
    if (e.type === "context_edit") edits.set(e.targetId, e);
  }
  function text(id: string, original: ContextEditableContent) {
    const edit = edits.get(id);
    if (edit?.replacement === null) return null;
    const content = edit ? edit.replacement?.content : original;
    if (typeof content === "string") return content;
    if (!Array.isArray(content)) return;
    const parts: string[] = [];
    for (const block of content) {
      if (block?.type !== "text" || typeof block.text !== "string") return;
      parts.push(block.text);
    }
    return parts.join("\n");
  }

  const objective = text(entry.id, entry.content) ?? "";
  if (!objective.trim()) return { blocked: true };
  const blocked = { blocked: true, objective } as const;
  const cut = branch.findLast(e => e.type === "compaction");
  const keep = cut ? branch.findIndex(e => e.id === cut.firstKeptEntryId) : 0;
  if (keep < 0) return blocked;
  if (start >= keep) return { objective };

  // Bound work before serialization. Never clip a possible revocation.
  function updates(end: number, limit: number) {
    let remaining = limit - objective.length;
    if (remaining < 0) return;
    const later: string[] = [];
    for (let i = start + 1; i < end; i++) {
      const e = branch[i];
      // Don't lose a chat correction or elevate custom events to user instructions.
      if (e.type === "custom_message" && e.customType === "lark" && edits.get(e.id)?.replacement !== null) return;
      if (e.type !== "message" || e.message.role !== "user") continue;
      const value = text(e.id, e.message.content);
      if (value === null) continue;
      if (value === undefined || value.length + 2 > remaining) return;
      remaining -= value.length + 2;
      later.push(value);
    }
    return later;
  }

  const budget = replayBudget(model);
  const later = updates(keep, budget.bytes);
  const replay = later && serialize(objective, later, budget);
  if (replay) return { objective, replay };

  // A new goal moves the start boundary past the retained tail too. Only
  // collect this full draft on explicit review, never in the context hook.
  return {
    ...blocked,
    draft() {
      const all = updates(branch.length, maxDraft);
      return all && [objective, ...all].join("\n\n");
    },
  };
}

function ready(ctx: ExtensionContext) {
  return ctx.mode === "tui" && ctx.hasUI && ctx.isIdle() && !ctx.hasPendingMessages() && !ctx.ui.getEditorText();
}

// Pi normalizes tabs and CR on paste. Do not silently transform code or
// render terminal controls or bidirectional overrides in a review prompt.
const unsafe = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/;

async function review(ctx: ExtensionContext, draft: string) {
  const { sessionManager, model, ui } = ctx;
  const leaf = sessionManager.getLeafId();
  const session = sessionManager.getSessionId();
  const budget = replayBudget(model);
  let prefill = draft;
  let echoes = 0;
  for (;;) {
    const title = prefill === draft
      ? "Shorten goal (oldest updates first; keep later edits). Submit fills prompt only; Esc cancels."
      : `Too long; keep editing. Serialized limit: either ${budget.units} UTF-16 units or ${budget.bytes} UTF-8 bytes. Not sent.`;
    const edited = await ui.editor(title, prefill);
    if (!edited?.trim()) return;

    // Pi invalidates captured contexts on session replacement or reload.
    try {
      if (ctx.sessionManager !== sessionManager) return;
    } catch { return; }
    if (sessionManager.getSessionId() !== session || sessionManager.getLeafId() !== leaf || ctx.model !== model || !ready(ctx)) {
      ui.notify("State changed during review; edits discarded and nothing sent.", "warning");
      return;
    }
    const next = edited.trim();
    if (next === draft.trim() || next === "resume" || next === "clear" || unsafe.test(edited)
        || edited.length > maxDraft) break;
    if (serialize(next, [], budget)) {
      ui.setEditorText("/goal " + next);
      ui.notify("Put /goal ... in the prompt. Review and send it to start a new goal.", "info");
      return;
    }

    // Preserve work on an oversize edit, even on a double Enter. Don't
    // reopen forever for an editor that merely echoes the prefill.
    echoes = next === prefill.trim() ? echoes + 1 : 0;
    if (echoes === 3) break;
    prefill = edited;
  }
  ui.notify("Nothing staged; edits discarded (unchanged, reserved resume/clear, unsafe or tab, or over 128k).", "warning");
}

export default function goal(pi: ExtensionAPI) {
  // Only the objective survives navigation. Permission to continue belongs to one Pi run.
  let run: { checks: number; usedTools: boolean; reported: boolean } | undefined;

  pi.registerCommand(key, {
    description: "Set or inspect a goal: /goal [objective | resume | clear] (Esc stops)",
    async handler(args, ctx) {
      const action = args.trim();
      const resume = action === "resume";
      const saved = !action || resume ? savedGoal(ctx) : undefined;
      if (saved?.blocked) {
        if (resume && saved.draft && ready(ctx)) {
          const draft = saved.draft();
          if (draft && !unsafe.test(draft)) return review(ctx, draft);
        }
        ctx.ui.notify(!action && saved.objective ? `${unavailable}\n${saved.objective}` : unavailable, "warning");
        return;
      }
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
      if (resume && !saved) {
        ctx.ui.notify("No goal to resume", "warning");
        return;
      }
      if (!resume) pi.appendEntry(key, action);
      run = { checks: 0, usedTools: false, reported: false };
      ctx.ui.setStatus(key, "🎯 Goal");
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
    const saved = savedGoal(ctx);
    if (!saved || saved.blocked) {
      ctx.abort();
      ctx.ui.notify("Cannot recover automatically. /goal resume might offer a draft in an idle TUI, or start a new goal.", "warning");
      return;
    }
    if (saved.replay) {
      const afterSummary = messages.findLastIndex(m => m.role === "compactionSummary") + 1;
      messages.splice(afterSummary, 0, { role: "user", content: saved.replay, timestamp: 0 });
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
