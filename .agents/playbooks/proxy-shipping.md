---
extends: shipping
when: 使用 pstack Shipping 准备将 Proxy PR 合入其目标分支。
---

# Proxy 合并

- **In** "**Resolve the forge, then verify each PR independently before it lands.**" 本步骤的用户路径实测按[合并前验收](../../docs/standards/proxy-development-conventions.md#合并前验收)执行。独立 verifier 确认项目级 `verify` 证据覆盖当前待合入版本时，复核并引用原报告即可给出 verdict。需要新证据时，在 verifier 的独立 worktree 按规范复跑受影响场景、相关套件或指定联合场景，再给出 verdict。记录复用依据、触发复跑的变更及证据链接。
- **In** "**Re-check that the verdicts still describe the code.**" 每次 head 或基线变化后，继续执行 Shipping 的版本、评审和检查核对。运行验收的复用与复跑范围按 Proxy 合并前验收规则判断，记录更新后的 verdict 及其覆盖的待合入版本。
