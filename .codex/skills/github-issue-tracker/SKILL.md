---
name: github-issue-tracker
description: 登记和更新 MNCommentManager 已确认的缺陷、回归和修复，或按明确请求管理本仓 Issue。
---

# MNCommentManager 缺陷登记

按本项目 `AGENTS.md` 的缺陷跟踪入口执行。若当前检出位于 MarginNote Addon，定位含 `Tooling/internal/config/workspace-catalog.json` 的 Addon 根，从该根读取 `Tooling/internal/skills/agents/github-issue-tracker/SKILL.md`。使用本地 Git 与 gh。持续授权覆盖本仓已确认缺陷的建单、复用与实质性进展更新，包括本地修复与待验收记录。

独立检出缺少共享入口时，同样执行以下步骤。

1. 用 `git remote -v` 核对目标仓库，用 `gh api user --jq .login` 核对当前账号为 `xkwxdyy`。固定 `repo=xkwxdyy/MNCommentManager`，用 `gh repo view "$repo" --json nameWithOwner,visibility` 核对仓库与可见性。隐藏凭据、私人卡片和私有插件实现，目标不符时保留本地草稿。
2. 用 `gh issue list --repo "$repo" --state all --search "关键词"` 检索，用 `gh issue view 编号 --repo "$repo" --comments` 核对记录。复用同一根因的 Issue，新增问题标题省略插件前缀。用 `gh issue create` 或 `gh issue comment`，均显式传 `--repo "$repo"` 和 `--body-file`。写后回读核对编号、正文和 URL。
3. 默认关联为 `refs #123`，区分本地提交、离线验证、包体与设备结果。关闭须另有针对该 Issue 的授权且全部相关验收已完成，届时才使用自动关闭关键词或关闭命令。登记授权仅涵盖上述 Issue 操作。
