<p align="center">
  <a href="https://github.com/norepfy/pi-buff"><img src="assets/pi-goal.svg" width="96" height="96" alt="pi-goal"></a>
</p>

<h1 align="center">pi-goal</h1>

<p align="center">
  <a href="README.md">English</a> · <a href="https://github.com/norepfy/pi-buff">pi-buff</a>
</p>

用自然语言给 Pi 设定目标，它会持续推进直到给出依据或因明确原因停止——无需反复催促「继续」。

```text
/goal 修复失败的测试并验证修复结果
```

也可直接引用文件：`/goal 按 GOAL.md 实现`。

## 安装

```bash
pi install npm:pi-buff-goal
```

或使用 Git：`pi install git:github.com/norepfy/pi-goal`。请只选一种来源（`pibuff` 使用 Git）；切换前先在原安装范围执行 `pi remove <旧来源>`。

需要 Pi 1.10+。

## 用法

| 命令 / 按键 | 作用 |
|---|---|
| `/goal <目标>` | 开始新目标。已有目标正在运行时，先询问是否替换，默认保留当前目标 |
| `/goal` | 查看当前分支的目标 |
| `/goal resume` | 恢复当前分支的目标 |
| `/goal clear` | 停止并清除当前目标，保留历史记录 |
| **Esc** | 立即停止，不会自行恢复 |

**一次只有一个目标。** 输入 `/goal 新目标` 时，只有明确选择替换才会停止当前目标。确认框中直接回车或按 Esc 都会保留原目标。也可以先用 `/goal clear`，再立即输入 `/goal 新目标`，无需确认或再按 Esc。

底栏显示 **🎯 Goal** 时可以随时发送修正。停止后仅 `/goal resume` 或新的 `/goal ...` 会再次启动。

## 运行前须知

- **停止不等于完成：** `Inactive` 表示目标不再续跑。Agent 报告受阻（包括等待外部结果）也会停止。后台通知可以触发新一轮对话，但不会恢复目标。请核查实际交付，仍需推进时用 `/goal resume`。
- **额外付费请求：** 未完成的回答最多可触发 8 次续跑，遇到一次无工具活动即停止。这些是额外的付费请求，不限制 Pi 原本的工具轮次。

<details>
<summary>恢复机制、长度限制与超限草稿</summary>

- **恢复机制：** 仅按顺序重放缺失的已归档用户消息，应用修改而不裁剪，也不依赖摘要；重放内容越大，单次请求成本可能越高。
- **长度限制：** 序列化后的文本必须满足 11,000 个 UTF-16 单元或 48,000 个 UTF-8 字节（均不超过 `window/5`）；运行中超限会停止。
- **超限草稿：** 空闲 TUI 下（输入框为空）运行 `/goal resume` 可按从旧到新的顺序生成包含目标及所有后续用户更新的草稿。精简并提交后会填入主输入框的 `/goal ...`，确认发送即全新开始（**Esc** 取消）。修改后的安全草稿若仍超限，会带着你的编辑重新打开（未改动重复提交则退出）。不提供部分草稿：隐藏/缺失起始消息、不支持的 Lark/图片、制表符、不安全控制字符或超过 128,000 个 UTF-16 单元均不符合条件。

</details>
