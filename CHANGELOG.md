# pi-goal

## [0.3.0]

- Pi checks the whole goal before accepting a completion report. It can reconsider a blocker when a tool has returned evidence. Checks may use extra model requests.
- With `pi-wake`, a goal can wait for a matching background job and continue when notified. Esc stops the goal.
- `/goal` shows the current state or last stop. Tab completes `resume` and `clear`.

- Pi 会在接受完成报告前核对整项目标。如果工具已返回证据，Pi 可以再次核对受阻原因。核验可能增加模型请求。
- 配合 `pi-wake`，目标可以等待关联的后台任务，收到通知后继续。按 Esc 可停止目标。
- `/goal` 可查看当前状态或上次停止原因。按 Tab 可补全 `resume` 和 `clear`。
