# pi-goal

## [0.6.0]

- Goals now use Pi's normal tool loop. No required closing phrase or extra request after a final answer. `PI_GOAL_MAX_CHECKS` no longer applies.
- The goal stays saved when the run ends. `/goal resume` shows the original objective. Background notifications and peer replies are ordinary inputs, not automatic restarts.
- Resume uses Pi's current context instead of replaying archived messages. A past screenshot, large log or chat request no longer blocks a restart.

- 改用 Pi 原生工具循环，不再要求固定结束语，也不会在最终回复后追加请求。`PI_GOAL_MAX_CHECKS` 不再生效。
- 本轮结束后仍保留目标。`/goal resume` 显示原目标。后台通知和同伴回信按普通输入处理，不自动重启目标。
- 恢复目标沿用 Pi 当前上下文，不再重放归档消息。曾经发过截图、长日志或聊天请求不再阻止启动。

## [0.5.0]

- Goals no longer stop after 16 automatic checks. Set `PI_GOAL_MAX_CHECKS` for a limit or press Esc to stop. Without a limit, charges can continue indefinitely.
- Queue a goal while Pi is busy. Confirm before replacing an active or queued goal.
- Goals can wait for local peer reviews and background jobs. Update the providers you use alongside pi-goal. Re-enter goals saved in the previous format.

- 默认不再限制为 16 次自动续跑。可用 `PI_GOAL_MAX_CHECKS` 设限，或按 Esc 停止。未设限时可能持续产生费用。
- Pi 忙时也可提交新目标。替换正在执行或排队的目标前需要确认。
- 可以等待本地会话的评审和后台任务。请一同更新所用的结果提供方；旧格式保存的目标需重新设定。

## [0.4.0]

- Automatic checks now have a visible limit instead of guessing progress from tool output. Each start or explicit resume allows 16 by default (`PI_GOAL_MAX_CHECKS`). This limits extra continuations, not total model costs.
- Queued input takes priority over the next tool call, including just after a background job starts.

- 自动续跑不再根据回执变化判断进度。每次新建或明确恢复目标时，默认可续跑 16 次（`PI_GOAL_MAX_CHECKS`），剩余次数可见。这限制的是额外续跑次数，不是模型总费用。
- 即使后台任务刚启动，也会先处理排队的输入，再允许调用工具。

## [0.3.0]

- Pi checks the whole goal before accepting a completion report. It can reconsider a blocker when a tool has returned evidence. Checks may use extra model requests.
- With `pi-wake`, a goal can wait for a matching background job and continue when notified. Esc stops the goal.
- `/goal` shows the current state or last stop. Tab completes `resume` and `clear`.

- Pi 会在接受完成报告前核对整项目标。如果工具已返回证据，Pi 可以再次核对受阻原因。核验可能增加模型请求。
- 配合 `pi-wake`，目标可以等待关联的后台任务，收到通知后继续。按 Esc 可停止目标。
- `/goal` 可查看当前状态或上次停止原因。按 Tab 可补全 `resume` 和 `clear`。
