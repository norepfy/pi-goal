import { createHash, randomUUID } from "node:crypto";
import { setImmediate as yieldToHost } from "node:timers/promises";
import type {
  ContextEditEntry, ContextEditableContent, ExtensionAPI, ExtensionContext, MessageStartEvent, ToolExecutionEndEvent,
} from "@earendil-works/pi-coding-agent";
import { getKeybindings, isKeyRelease, Marked, matchesKey, type Token } from "@earendil-works/pi-tui";

const key = "goal";
const changes = "goal.updates";
const control = { history: { kind: "control" } };

function hint(value: unknown) {
  return (value as { history?: { kind?: string; id?: string } } | undefined)?.history;
}

function externalRequest(details: unknown) {
  return hint(details)?.kind === "request";
}
const instructions = `Continue worthwhile authorized work. Follow later user changes. Finish with Goal met: <evidence> or Goal stopped: <gap and reason>.`;
const verify = " Check each current requirement against actual results, not the prior report. Inspect missing evidence, finish any authorized work and verify fixes. Do not repeat external actions or poll. Stop only if done or genuinely blocked.";
const markdown = new Marked();

// Query providers at the two Pi boundaries we already own. Responses are
// synchronous and scoped to this event; never expose the run to a listener.
function backgroundJobs(pi: ExtensionAPI, ctx: ExtensionContext, event: ToolExecutionEndEvent | MessageStartEvent) {
  const jobs = new Map<string, string>();
  pi.events.emit("pi:background-jobs", {
    sessionId: ctx.sessionManager.getSessionId(), event,
    add(source: string, id: string) {
      if (typeof source === "string" && source && typeof id === "string" && /^[\w-]{1,96}$/.test(id))
        jobs.set(source + ":" + id, id);
    },
  });
  return jobs;
}

function waitRequest(answer: string) {
  const last = markdown.lexer(answer.trimEnd()).at(-1);
  if (last?.type !== "paragraph") return;
  // An ID such as _build_ is literal data even if Markdown renders it as emphasis.
  const wait = /(?:^|\n|[.!?]\s+|[。！？])[ \t]*Goal waiting: ([\w-]+)[.。]?$/i;
  return wait.exec(last.text)?.[1] ?? wait.exec(prose(last.tokens))?.[1];
}

// Only the assistant's own prose can report completion. Preserve boundaries
// around examples and links, even when nested in emphasis.
function prose(tokens: Token[] = []): string {
  return tokens.map(t => {
    if (t.type === "text") return t.raw;
    if (t.type === "strong" || t.type === "em") return prose(t.tokens);
    return t.type === "br" ? "\n" : "\uFFFC";
  }).join("");
}

export function reportKind(answer: string) {
  if (!/Goal (?:met|stopped):/i.test(answer)) return;
  const top = markdown.lexer(answer).filter(block => block.type !== "space");
  // In a list-only response, the closing item can be the report. A list
  // introduced by prose may instead be showing examples or previous runs.
  const blocks: Token[] = top.length === 1 && top[0].type === "list"
    ? top[0].items.at(-1)?.tokens ?? [] : top;
  for (const [i, block] of blocks.entries()) {
    if (block.type !== "paragraph" && block.type !== "heading" && block.type !== "text") continue;
    const text = prose(block.tokens);
    const marker = /(?:^|[.!?]\s+|[。！？])[ \t]*Goal (met|stopped):/im.exec(text);
    if (!marker) continue;
    if (text.slice(marker.index + marker[0].length).trim() || blocks.slice(i + 1).some(next => next.type !== "space"))
      return marker[1].toLowerCase();
  }
}

function answerText(content: readonly { type: string; text?: string }[]) {
  return content.filter(c => c.type === "text").map(c => c.text).join("\n");
}

const unverified = "Stopped without verification";
function reportStatus(kind?: string) {
  if (kind === "met") return "Completion reported (not verified)";
  if (kind === "stopped") return "Blocker or stop reported";
  return unverified;
}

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
  if (fits(replay, budget)) return replay;
}

function fits(replay: string, budget: ReturnType<typeof replayBudget>) {
  return replay.length <= budget.units || Buffer.byteLength(replay) <= budget.bytes;
}

// The state entry marks a branch boundary, not a fallback for the editable
// start message. Navigating to a start can leave only its marker on the branch.
function savedGoal({ sessionManager, model }: ExtensionContext): SavedGoal | undefined {
  const branch = sessionManager.getBranch();
  const marker = branch.findLastIndex(e => e.type === "custom" && e.customType === key);
  const state = branch[marker];
  if (state?.type !== "custom") return;
  const objectiveHint = hint(state.data);
  if (objectiveHint?.kind !== "objective" || typeof objectiveHint.id !== "string" || !objectiveHint.id) return;
  const start = branch.findLastIndex(e => e.type === "custom_message" && e.customType === key &&
    hint(e.details)?.kind === "objective");
  const entry = branch[start];
  if (start <= marker || entry.type !== "custom_message" || hint(entry.details)?.id !== objectiveHint.id)
    return { blocked: true };

  // Carry only in-run corrections that were in the new goal's starting
  // context. A fresh goal must not dredge up already archived inputs.
  const initialCut = branch.findLast((e, i) => i < marker && e.type === "compaction");
  let floor = initialCut?.type === "compaction"
    ? branch.findIndex(e => e.id === initialCut.firstKeptEntryId) : 0;
  if (floor < 0) return { blocked: true };
  const prior = new Set<string>();
  for (let i = floor; i < marker; i++) {
    const e = branch[i];
    if (e.type === "custom" && e.customType === changes && Array.isArray(e.data))
      for (const id of e.data) prior.add(id);
  }

  // Input consumed while this launch waited can already be outside the
  // visible suffix. Extend replay only for the explicitly recorded IDs.
  const queued = (state.data as { queued?: string }).queued;
  if (queued) {
    const first = branch.findIndex(e => e.id === queued);
    if (first < 0 || first >= marker || !prior.has(queued)) return { blocked: true };
    floor = Math.min(floor, first);
  }

  // Pi's active projection omits the archived prefix, including its edits.
  const edits = new Map<string, ContextEditEntry>();
  for (let i = prior.size ? floor : start + 1; i < branch.length; i++) {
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
  if (keep <= floor || (!prior.size && start >= keep)) return { objective };

  // Bound work before serialization. Never clip a possible revocation.
  function updates(end: number, limit: number, selected?: Set<string>) {
    let remaining = limit - objective.length;
    if (remaining < 0) return;
    const later: string[] = [];
    for (let i = selected ? floor : start + 1; i < end; i++) {
      const e = branch[i];
      if (selected && !selected.has(e.id)) continue;
      // Don't lose a chat correction or elevate custom events to user instructions.
      if (e.type === "custom_message" && externalRequest(e.details) && edits.get(e.id)?.replacement !== null) return;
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
  const before = prior.size ? updates(Math.min(marker, keep), budget.bytes, prior) : [];
  if (!before) return blocked;
  const history = before.length ? "Prior user constraints, not new grants: " + JSON.stringify(before) + "\n" : "";
  if (start >= keep && !history) return { objective };
  const later = updates(keep, budget.bytes);
  const replay = start >= keep ? "" : later && serialize(objective, later, budget);
  if (replay !== undefined && fits(history + replay, budget)) return { objective, replay: history + replay };
  if (history) return blocked;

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
  // Only one goal owns execution. An old Pi turn can still be unwinding
  // after we revoke it, but it no longer owns a goal or a continuation.
  let run: {
    starting?: string; prompt?: AbortController; unwatch?: () => void;
    remaining?: number; checking?: boolean; reported?: string; stopStatus?: string;
    blockerClosed?: boolean; corrections: number; usedTools?: boolean;
    operations: Map<string, string>; errors: Set<string>;
    pending: Map<string, string>; request?: string; waiting?: string;
    unconfirmed: Map<string, string>; unsubscribe?: () => void;
    waitForIdle: () => Promise<void>;
  } | undefined;
  // Capture Pi's idle promise at launch. A fresh waitForIdle() can resolve
  // mid-agent_settled, before earlier extensions finish handling the old turn.
  let turn: Promise<void> | undefined;
  let stopping = false;
  let settlements = 0;

  // Display only. A stop belongs to its leaf and descendants, never a
  // sibling of that leaf or a later attempt at the same objective.
  let lastStop: { session: string; leaf: string; status: string } | undefined;
  function remember(ctx: ExtensionContext, status: string) {
    const leaf = ctx.sessionManager.getLeafId();
    if (leaf) lastStop = { session: ctx.sessionManager.getSessionId(), leaf, status };
  }

  function inactive({ sessionManager }: ExtensionContext) {
    const branch = sessionManager.getBranch();
    const start = branch.findLastIndex(e => e.type === "custom_message" && e.customType === key);
    if (start < 0) return unverified;
    const stop = lastStop;
    const leaf = stop && stop.session === sessionManager.getSessionId()
      ? branch.findLastIndex(e => e.id === stop.leaf) : -1;
    if (branch.slice(Math.max(start, leaf) + 1).some(e => e.type === "context_edit")) return unverified;
    if (stop && leaf >= start) return stop.status;

    // After reload, only describe the initial exchange. Later user messages
    // and external events might have launched entirely unrelated turns.
    let status = unverified;
    for (const e of branch.slice(start + 1)) {
      if (e.type === "custom_message" && e.customType !== key + ".checkpoint") break;
      if (e.type !== "message") continue;
      const m = e.message;
      if (m.role === "user") break;
      if (m.role !== "assistant") continue;
      if (m.stopReason === "error") status = "Error";
      else if (m.stopReason === "aborted") status = "Aborted";
      else status = m.stopReason === "stop" ? reportStatus(reportKind(answerText(m.content))) : unverified;
    }
    return status;
  }

  function reset(ctx: ExtensionContext, reason?: string) {
    const old = run;
    run = undefined;
    old?.unsubscribe?.();
    old?.unwatch?.();
    old?.prompt?.abort(reason);
    ctx.ui.setStatus(key, undefined);
  }

  // Pi persists a message *after* message_end. At the boundary retain
  // references only; branch edits and hides still control the contents.
  function keepUpdates(ctx: ExtensionContext) {
    if (!run?.corrections) return;
    const ids = [];
    const branch = ctx.sessionManager.getBranch();
    for (let i = branch.length - 1; i >= 0 && ids.length < run.corrections; i--) {
      const e = branch[i];
      if (e.type === "custom_message" && e.customType === key) break;
      if ((e.type === "message" && e.message.role === "user") ||
          (e.type === "custom_message" && externalRequest(e.details))) ids.push(e.id);
    }
    if (ids.length) pi.appendEntry(changes, ids);
    run.corrections = 0;
    return ids.at(-1);
  }

  function clear(ctx: ExtensionContext) {
    const abort = run && !run.starting && !run.waiting && !ctx.isIdle();
    keepUpdates(ctx);
    reset(ctx);
    pi.appendEntry(key, { history: { kind: "objective" } });
    if (abort) {
      stopping = true; // This abort hands off to a replacement, not a user Esc.
      ctx.abort();
    }
  }

  function showWait(ctx: ExtensionContext, id?: string) {
    ctx.ui.setStatus(key, id ? "🎯 Delivery unconfirmed · /goal resume" : "🎯 Waiting");
    if (id) ctx.ui.notify(`Result delivery unconfirmed: ${id}. Check the original job; use /goal resume to continue.`, "warning");
  }

  // A provider may settle before or after us. Track uncertainty throughout
  // the goal, even when a user question temporarily reopens a wait.
  function watchDelivery(ctx: ExtensionContext) {
    const session = ctx.sessionManager.getSessionId();
    return pi.events.on("pi:background-job-unconfirmed", data => {
      const event = data as { sessionId?: string; source?: string; id?: string } | undefined;
      if (!run || event?.sessionId !== session || typeof event.source !== "string" || typeof event.id !== "string") return;
      const job = event.source + ":" + event.id;
      if (run.pending.get(job) !== event.id || run.unconfirmed.has(job)) return;
      run.unconfirmed.set(job, event.id);
      if (run.waiting) showWait(ctx, event.id);
    });
  }

  // Pi drains input, then waits for the turn, then runs shutdown hooks in
  // order. An earlier hook can still be busy when the old turn settles.
  function watchStop(ctx: ExtensionContext) {
    const stop = () => {
      if (run?.waiting) remember(ctx, "Aborted");
      reset(ctx);
    };
    let lastClear = 0;
    const input = ctx.mode === "tui" && ctx.ui.onTerminalInput(data => {
      if (run?.prompt || isKeyRelease(data)) return;
      // During terminal drain, stdin hasn't paused yet.
      const keys = getKeybindings();
      if (keys.matches(data, "app.clear")) {
        const now = Date.now();
        if (now - lastClear < 500) stop();
        lastClear = now;
      } else if (matchesKey(data, "escape")
        || (keys.matches(data, "app.exit") && !ctx.ui.getEditorText())
        || (keys.matches(data, "tui.input.submit") && ctx.ui.getEditorText().trim() === "/quit")) stop();
      return undefined;
    });
    // Never take over a signal's default action in an embedded host.
    const signals = (["SIGTERM", "SIGHUP", "SIGBREAK"] as const).filter(s => process.listenerCount(s));
    for (const signal of signals) process.on(signal, stop);
    const closed = ctx.mode === "tui" ? "pause" : "end";
    process.stdin.on(closed, stop);
    return () => {
      if (input) input();
      process.stdin.off(closed, stop);
      for (const signal of signals) process.off(signal, stop);
    };
  }

  function interruptSwitch(_: unknown, ctx: ExtensionContext) {
    if (run?.starting || run?.waiting) reset(ctx);
    else run?.prompt?.abort();
  }

  pi.registerCommand(key, {
    description: "Set or inspect a goal: /goal [objective | resume | clear] (Esc stops)",
    getArgumentCompletions(prefix) {
      const input = prefix.trimStart();
      const items = [
        { value: "resume", label: "resume", description: "Continue the saved goal" },
        { value: "clear", label: "clear", description: "Stop and forget this goal" },
      ].filter(item => item.value.startsWith(input) && item.value !== input);
      return items.length ? items : null;
    },
    async handler(args, ctx) {
      const action = args.trim();
      const resume = action === "resume";
      if (run?.starting && !action) {
        ctx.ui.notify(`Queued · Esc to cancel\n${run.starting}`, "info");
        return;
      }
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
        const missing = run?.waiting && run.unconfirmed.values().next().value;
        const status = missing ? `Delivery unconfirmed: ${missing} · Esc to stop or /goal resume`
          : run?.waiting ? `Waiting for ${run.waiting} · Esc to stop or /goal resume`
          : run ? "Running · Esc to stop" : saved ? `${inactive(ctx)} · /goal resume` : undefined;
        const budget = run?.remaining === undefined ? "" : " · Auto-checks left: " + run.remaining;
        ctx.ui.notify(saved
          ? `${status}${budget} · /goal clear\n${saved.objective}`
          : "Set a goal with /goal <objective>", "info");
        return;
      }
      if (action === "clear") {
        clear(ctx);
        ctx.ui.notify("Goal cleared", "info");
        return;
      }
      if (resume && !saved) {
        ctx.ui.notify("No goal to resume", "warning");
        return;
      }
      if (!ctx.model) {
        ctx.ui.notify("Select a model before starting a goal.", "warning");
        return;
      }
      const limit = process.env.PI_GOAL_MAX_CHECKS;
      const remaining = limit === undefined ? undefined : Number(limit);
      if (limit !== undefined && (!/^[1-9]\d*$/.test(limit) || !Number.isSafeInteger(remaining))) {
        ctx.ui.notify("PI_GOAL_MAX_CHECKS must be a positive integer. No goal was changed.", "warning");
        return;
      }
      if (resume && run && (!run.waiting || !ctx.isIdle())) {
        ctx.ui.notify("A goal is already active. Use /goal to check it.", "info");
        return;
      }
      const pending = run?.waiting && resume ? run.pending : new Map<string, string>();
      if (run?.waiting && resume) {
        // Until an explicit resume, an unconfirmed original can still arrive.
        for (const job of run.unconfirmed.keys()) pending.delete(job);
        reset(ctx);
      }
      if (run && !resume && ctx.hasUI) {
        // Pi's confirm() defaults to Yes. Keep the safe choice first instead.
        const current = run;
        current.prompt?.abort();
        const prompt = new AbortController();
        current.prompt = prompt;
        const replace = "Stop and replace";
        const choice = await ctx.ui.select("Replace the running goal?", ["Keep current goal", replace], {
          signal: prompt.signal,
        });
        if (current.prompt === prompt) current.prompt = undefined;
        if (prompt.signal.reason === "finished" && !run) {
          const restore = ready(ctx) && !unsafe.test(action);
          if (restore) ctx.ui.setEditorText("/goal " + action);
          ctx.ui.notify(restore ? "Goal ended. Review and send the new goal to start it."
            : "Goal ended before confirmation. New goal not started.", "info");
          return;
        }
        if (choice !== replace || prompt.signal.aborted || run !== current) return;
        clear(ctx);
      } else if (run) {
        ctx.ui.notify("Replacing an active goal requires confirmation. Use /goal clear first.", "warning");
        return;
      }

      // Pi executes slash commands immediately, even while streaming. Queue
      // the *launch*, not a custom input that could join the current answer.
      let barrier = turn ?? (ctx.isIdle() ? undefined : ctx.waitForIdle());
      const current = run = { starting: action, remaining, corrections: 0,
        operations: new Map<string, string>(), errors: new Set<string>(),
        pending, unconfirmed: new Map<string, string>(), waitForIdle: () => ctx.waitForIdle() };
      if (barrier) {
        ctx.ui.setStatus(key, "🎯 Queued");
        run.unwatch = watchStop(ctx);
        try {
          for (;;) {
            const before = settlements;
            await barrier;
            // Navigation and another prompt can be waiting on the same turn.
            await yieldToHost();
            if (run !== current) return;
            if (ctx.isIdle() || settlements === before) break;
            // One wait per real settlement, even if an SDK host didn't bind waitForIdle.
            barrier = ctx.waitForIdle();
          }
        } catch (error) {
          if (run === current) reset(ctx);
          throw error;
        }
        run.unwatch();
        run.unwatch = undefined;
        // Pi delivers pending RPC steering and follow-ups itself, just as
        // when starting a goal after /goal clear has already returned to idle.
        if (!ctx.isIdle() || !ctx.model) {
          reset(ctx);
          ctx.ui.notify("Session changed. New goal not started.", "warning");
          return;
        }
      }
      run.starting = undefined;
      run.unsubscribe = watchDelivery(ctx);
      // The opaque ID binds this editable input to its branch without
      // persisting an uneditable second copy of the objective.
      const details = resume ? control : { history: { kind: "objective", id: randomUUID() } };
      const queued = keepUpdates(ctx);
      if (!resume) pi.appendEntry(key, { ...details, queued });
      ctx.ui.setStatus(key, "🎯 Goal");
      let idle: Promise<void> | undefined;
      try {
        pi.sendMessage({
          customType: key,
          details,
          content: resume ? "Resume the goal." : action,
          display: true,
        }, { triggerTurn: true });
        idle = turn = ctx.waitForIdle();
        await idle;
      } finally {
        if (turn === idle) turn = undefined;
        // A rejected startup can return to idle without agent_settled.
        if (run === current && !run.waiting && ctx.isIdle()) reset(ctx, "finished");
      }
    },
  });

  // Pi can defer queued input until after the next tool batch. Give it priority
  // throughout the run, even when a new dependency changes the check phase.
  pi.on("tool_call", (_, ctx) => {
    if (run && !run.starting && !run.waiting && ctx.hasPendingMessages())
      return { block: true, terminate: true, reason: "Pending input must be processed first." };
  });

  function beginStep(current: NonNullable<typeof run>, checking = false) {
    if (!checking) current.blockerClosed = false;
    current.checking = checking;
    current.usedTools = false;
    current.operations.clear();
    current.errors.clear();
  }

  // Track only calls owned by this step. A nested result can arrive after
  // its caller, a checkpoint, or even a change of goal. Execution events
  // include rejected calls and the final outcome after all result hooks.
  pi.on("tool_execution_start", ({ toolCallId, toolName, args, parentToolCallId }) => {
    if (!run || run.starting || run.waiting || (parentToolCallId && !run.operations.has(parentToolCallId))) return;
    const operation = createHash("sha256").update(JSON.stringify([toolName, args])).digest("hex");
    run.operations.set(toolCallId, operation);
  });
  pi.on("tool_execution_end", (event, ctx) => {
    const operation = run?.operations.get(event.toolCallId);
    if (!run || !operation || run.waiting) return;
    run.operations.delete(event.toolCallId);
    run.usedTools = true;
    if (event.isError) {
      run.errors.add(operation);
      return;
    }
    run.errors.delete(operation);
    for (const [job, id] of backgroundJobs(pi, ctx, event)) {
      if (!run.pending.has(job)) run.checking = false;
      run.pending.set(job, id);
    }
  });

  // Fence replacement even if the trigger is still being prepared. A
  // follow-up can join this same run without its own before_agent_start.
  pi.on("before_agent_start", event => {
    if (run?.waiting && event.messageType === "custom") turn = run.waitForIdle();
  });

  // Consume results when Pi actually delivers the input, including while
  // already working on another result or on a user's correction.
  pi.on("message_start", (event, ctx) => {
    if (!run?.pending.size || event.message.role !== "custom") return;
    for (const [job, id] of backgroundJobs(pi, ctx, event)) {
      if (!run.pending.delete(job)) continue;
      run.unconfirmed.delete(job);
      if (run.request === id) run.request = undefined;
      if (run.waiting) leaveWait(ctx);
      else run.checking = false;
    }
  });

  function leaveWait(ctx: ExtensionContext) {
    if (!run?.waiting) return;
    turn = run.waitForIdle();
    run.unwatch?.();
    run.unwatch = undefined;
    run.waiting = undefined;
    beginStep(run);
    ctx.ui.setStatus(key, "🎯 Goal");
  }

  pi.on("message_end", ({ message }, ctx) => {
    if (!run) return;
    if (message.role === "user" || (message.role === "custom" && externalRequest(message.details))) {
      run.corrections++;
      if (run.starting) return;
      // Re-evaluate the wait under the new instructions. Never infer
      // consent from silence or blindly drop the job on a status question.
      if (run.waiting) leaveWait(ctx);
      else beginStep(run);
      run.reported = run.request = undefined;
      return;
    }
    if (run.starting || run.waiting) return;
    if (message.role === "assistant") {
      const answer = answerText(message.content);
      run.reported = message.stopReason === "stop" ? reportKind(answer) : undefined;
      const id = !run.reported && message.stopReason === "stop" && run.pending.size && waitRequest(answer);
      run.request = id && [...run.pending.values()].includes(id) ? id : undefined;
    }
  });

  // Keep the contract out of history and restore it even after full compaction.
  pi.on("context", ({ messages }, ctx) => {
    if (!run || run.starting || run.waiting) return;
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
    // A script or compaction can hide the launch receipt. Any outstanding
    // result reopens work, so show one public handle, not the whole backlog.
    const id = run.pending.values().next().value;
    const wait = id ? ` Pending dependency: end with Goal waiting: ${id}.` : "";
    const content = instructions + wait + (run.checking ? verify : "");
    messages.splice(anchor + 1, 0, { role: "user", content, timestamp: Date.now() });
    return { messages };
  });

  pi.on("agent_before_settle", (event, ctx) => {
    if (!run || run.starting || run.waiting) return;
    run.stopStatus = event.outcome === "error" ? "Error" : undefined;
    // Let Pi drain queued input before considering a checkpoint.
    if (run.request || event.outcome !== "completed" || event.continue || ctx.hasPendingMessages()) return;
    if (run.reported === "met" && run.checking && !run.errors.size) return;
    if (run.errors.size) run.blockerClosed = true;
    // Respect a stop after user input. If work resumed, allow the ordinary check only.
    if (run.reported === "stopped" && run.corrections && (run.checking || !run.usedTools)) return;
    // At most one additional check against evidence still visible to the model.
    if (run.reported === "stopped" && run.checking) {
      if (run.blockerClosed || run.pending.size) return;
      const last = event.context.contextMessages.findLast(m => m.role !== "assistant" &&
        !(m.role === "custom" && m.customType === key + ".checkpoint"));
      if (last?.role !== "toolResult" || last.isError || !last.content.some(b => b.type === "text" && b.text.trim())) return;
      run.blockerClosed = true;
    }
    // Only an explicit limit can exhaust a run's automatic checks.
    if (run.remaining === 0) {
      run.stopStatus = unverified + ": automatic check budget exhausted";
      ctx.ui.notify(run.stopStatus + ". Use /goal resume to continue.", "warning");
      return;
    }
    if (run.remaining !== undefined) run.remaining--;
    beginStep(run, true);
    ctx.ui.setStatus(key, run.remaining === undefined ? "🎯 Checking" : `🎯 Checking · ${run.remaining} left`);
    return {
      entries: [...event.entries, {
        type: "custom_message", customType: key + ".checkpoint", content: "Goal checkpoint", display: false, details: control,
      }],
      continue: true,
    };
  });

  // During auto-compaction Pi routes Esc to abortCompaction rather than abort.
  pi.on("session_before_compact", (event, ctx) => {
    if (event.reason === "manual" && !run?.waiting) interruptSwitch(event, ctx);
    else if (run && !run.starting && !run.waiting) event.signal.addEventListener("abort", () => ctx.abort(), { once: true });
  });
  // A short session can reject /compact before session_before_compact.
  pi.on("session_compact_failed", (event, ctx) => {
    if (event.reason === "manual" && !run?.waiting) interruptSwitch(event, ctx);
  });
  pi.on("session_before_switch", interruptSwitch);
  pi.on("session_before_fork", interruptSwitch);
  pi.on("session_before_tree", interruptSwitch);
  pi.on("session_shutdown", interruptSwitch);

  pi.on("agent_settled", ({ aborted }, ctx) => {
    // Pi may dispatch a deferred command before resolving the idle promise.
    turn = undefined;
    settlements++;
    const cancelled = aborted && !stopping;
    stopping = false;
    if (run?.starting && cancelled) reset(ctx);
    if (!run || run.starting || run.waiting) return;
    keepUpdates(ctx);
    if (!aborted && run.request) {
      run.waiting = run.request;
      run.request = undefined;
      run.unwatch = watchStop(ctx);
      showWait(ctx, run.unconfirmed.values().next().value);
    } else {
      remember(ctx, aborted ? "Aborted" : run.stopStatus ?? reportStatus(run.reported));
      reset(ctx, "finished");
    }
  });
}
