import { randomUUID } from "node:crypto";
import { setImmediate as yieldToHost } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
import type { ExtensionAPI, ExtensionContext, SessionEntry } from "@earendil-works/pi-coding-agent";
import { getKeybindings, isKeyRelease, matchesKey, Text } from "@earendil-works/pi-tui";

const key = "goal";
const outcome = "goal.stop";
const resumeText = "Resume the goal. Verify the latest requirements and recheck any blockers.";
const instructions = `Keep working toward the goal under the latest user instructions. Verify the actual result against all requirements and fix gaps before reporting completion with evidence. If no authorized step is possible now, explain the gap and next step. Do not poll or repeat external actions.`;

function objectiveId(value: unknown) {
  const h = (value as { history?: { kind?: string; id?: string } } | undefined)?.history;
  if (h?.kind === "objective") return h.id;
}

// Commands use the latest marker; each resume card points to its own start.
// A clear or a branch ending between marker and start has no resumable goal.
function goalOn(branch: SessionEntry[], sourceId?: string) {
  const entry = branch.findLast(e => e.type === "custom_message" && e.customType === key &&
    (sourceId ? e.id === sourceId : objectiveId(e.details)));
  if (entry?.type !== "custom_message" || !objectiveId(entry.details)) return;
  if (!sourceId) {
    const marker = branch.findLast(e => e.type === "custom" && e.customType === key);
    if (marker?.type !== "custom" || objectiveId(marker.data) !== objectiveId(entry.details)) return;
  }
  const edit = branch.findLast(e => e.type === "context_edit" && e.targetId === entry.id);
  const content = edit?.type === "context_edit" ? edit.replacement?.content : entry.content;
  const objective = typeof content === "string" ? content :
    content?.every(b => b.type === "text") ? content.map(b => b.text).join("\n") : undefined;
  if (objective?.trim()) return { objective, sourceId: entry.id };
}

function ready(ctx: ExtensionContext) {
  return ctx.mode === "tui" && ctx.hasUI && ctx.isIdle() && !ctx.hasPendingMessages() && !ctx.ui.getEditorText();
}

// Don't restore control characters or text that Pi normalizes on paste.
const unsafe = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/;

export default function goal(pi: ExtensionAPI) {
  let run: {
    starting?: string;
    unwatch?: () => void;
    prompt?: { controller: AbortController; choice: Promise<string | undefined> };
    failed?: boolean;
  } | undefined;
  // During agent_settled, a fresh waitForIdle() can resolve before earlier handlers finish.
  let turn: Promise<void> | undefined;
  let settlements = 0;
  let stopping = false;

  // Persist the actual stop, not a guess from a later turn or edited history.
  function inactive({ sessionManager }: ExtensionContext, sourceId: string) {
    const last = sessionManager.getBranch().findLast(e => (e.type === "context_edit" && e.targetId === sourceId) ||
      (e.type === "custom_message" && e.customType === key) || (e.type === "custom" && e.customType === outcome));
    return last?.type === "custom" && typeof last.data === "string" ? last.data : "Inactive";
  }

  function reset(ctx: ExtensionContext, reason?: string) {
    const old = run;
    run = undefined;
    old?.unwatch?.();
    old?.prompt?.controller.abort(reason);
    ctx.ui.setStatus(key, undefined);
  }

  function clear(ctx: ExtensionContext) {
    const abort = run && !run.starting && !ctx.isIdle();
    reset(ctx);
    pi.appendEntry(key, { history: { kind: "objective" } });
    if (abort) {
      stopping = true; // This abort hands off to a replacement, not a user Esc.
      ctx.abort();
    }
  }

  // Pi drains input, then waits for the turn, then runs shutdown hooks in
  // order. An earlier hook can still be busy when the old turn settles.
  function watchStop(ctx: ExtensionContext) {
    const stop = () => reset(ctx);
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
    if (run?.starting) reset(ctx);
    else run?.prompt?.controller.abort();
  }

  // Resume cards point to the editable original, never a second copy in history or the model request.
  let manager: ExtensionContext["sessionManager"] | undefined;
  pi.on("session_start", (_, ctx) => { manager = ctx.sessionManager; });
  pi.registerMessageRenderer<{ sourceId?: string }>(key, (message, { outputPad }, theme) => {
    const id = message.details?.sourceId;
    if (!id || !manager || message.content !== resumeText) return;
    const objective = goalOn(manager.getBranch(), id)?.objective;
    if (!objective) return;
    const label = theme.fg("customMessageLabel", theme.bold("[goal] Resuming"));
    const body = theme.fg("customMessageText", stripVTControlCharacters(objective));
    return new Text(label + "\n\n" + body, outputPad, 1, line => theme.bg("customMessageBg", line));
  });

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
      if (action === "clear") {
        clear(ctx);
        return ctx.ui.notify("Goal cleared", "info");
      }
      if (!action && run?.starting) return ctx.ui.notify(`Queued · Esc to cancel\n${run.starting}`, "info");
      if (resume && run) return ctx.ui.notify("A goal is already active. Use /goal to check it.", "info");
      const saved = !action || resume ? goalOn(ctx.sessionManager.getBranch()) : undefined;
      if (!action) {
        if (!saved) return ctx.ui.notify("Set a goal with /goal <objective>", "info");
        const status = run ? "Running · Esc to stop" : `${inactive(ctx, saved.sourceId)} · /goal resume`;
        return ctx.ui.notify(`${status} · /goal clear\n${saved.objective}`, "info");
      }
      if (resume && !saved) return ctx.ui.notify("No goal to resume", "warning");
      if (!ctx.model) return ctx.ui.notify("Select a model before starting a goal.", "warning");
      if (run) {
        if (!ctx.hasUI) return ctx.ui.notify("Replacing an active goal requires confirmation. Use /goal clear first.", "warning");
        // Pi's confirm() defaults to Yes. Keep the safe choice first instead.
        const current = run;
        current.prompt?.controller.abort();
        const controller = new AbortController();
        const replace = "Stop and replace";
        const choice = ctx.ui.select("Replace the current goal?", ["Keep current goal", replace], { signal: controller.signal });
        current.prompt = { controller, choice };
        const selected = await choice;
        if (current.prompt?.controller === controller) current.prompt = undefined;
        if (controller.signal.reason === "finished" && !run) {
          const restore = ready(ctx) && !unsafe.test(action);
          if (restore) ctx.ui.setEditorText("/goal " + action);
          ctx.ui.notify(restore ? "Goal ended. Review and send the new goal to start it."
            : "Goal ended before confirmation. New goal not started.", "info");
          return;
        }
        if (selected !== replace || controller.signal.aborted || run !== current) return;
        clear(ctx);
      }

      // Queue only the launch, not the content of a goal in an unrelated turn.
      const current = run = { starting: saved?.objective ?? action };
      try {
        if (turn || !ctx.isIdle()) {
          ctx.ui.setStatus(key, "🎯 Queued");
          run.unwatch = watchStop(ctx);
          do {
            const before = settlements;
            await (turn ?? ctx.waitForIdle());
            await yieldToHost();
            while (run === current && run.prompt) await run.prompt.choice;
            if (run !== current) return;
            if (before === settlements) break; // Unbound SDK hosts can supply a no-op wait.
          } while (!ctx.isIdle());
          if (!ctx.isIdle() || !ctx.model) return ctx.ui.notify("Session changed. New goal not started.", "warning");
          run.unwatch();
          run.unwatch = undefined;
        }
        run.starting = undefined;
        const details = saved ? { history: { kind: "control" }, sourceId: saved.sourceId }
          : { history: { kind: "objective", id: randomUUID() } };
        if (!resume) pi.appendEntry(key, details);
        ctx.ui.setStatus(key, "🎯 Goal");
        pi.sendMessage({ customType: key, details, content: resume ? resumeText : action, display: true },
          { triggerTurn: true });
        turn = ctx.waitForIdle();
        await turn;
      } finally {
        // Startup can fail without an agent_settled event.
        if (run === current && (run.starting || ctx.isIdle())) {
          turn = undefined;
          reset(ctx, "finished");
        }
      }
    },
  });

  // Process queued user input before the next tool batch.
  pi.on("tool_call", (_, ctx) => {
    if (run && !run.starting && ctx.hasPendingMessages())
      return { block: true, terminate: true, reason: "Pending input must be processed first." };
  });

  // Run guidance is transient. Leave the conversation and its history to Pi.
  pi.on("context", ({ messages }) => {
    if (!run || run.starting) return;
    const lastInput = messages.findLastIndex(m => m.role !== "assistant" && m.role !== "toolResult");
    messages.splice(lastInput + 1, 0, { role: "user", content: instructions, timestamp: Date.now() });
    return { messages };
  });

  // During startup Pi routes Esc to the active operation, not the goal.
  pi.on("session_before_compact", ({ signal }, ctx) => {
    if (run && !run.starting) signal.addEventListener("abort", () => ctx.abort(), { once: true });
  });

  pi.on("agent_before_settle", ({ outcome }) => {
    if (run && !run.starting) run.failed = outcome === "error";
  });

  pi.on("session_before_switch", interruptSwitch);
  pi.on("session_before_fork", interruptSwitch);
  pi.on("session_before_tree", interruptSwitch);
  pi.on("session_shutdown", interruptSwitch);

  pi.on("agent_settled", ({ aborted }, ctx) => {
    turn = undefined;
    settlements++;
    const cancelled = aborted && !stopping;
    stopping = false;
    if (run?.starting && cancelled) reset(ctx);
    if (!run || run.starting) return;
    pi.appendEntry(outcome, aborted ? "Aborted" : run.failed ? "Error" : "Run ended · see reply");
    reset(ctx, "finished");
  });
}
