# pi-goal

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
