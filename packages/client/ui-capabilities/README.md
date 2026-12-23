# @deepseek-ai/dsh-client-ui-capabilities

智界产品内置的 Skills / MCP 管理页：Host 提供 `/dsh-plugin-capabilities/*` 路由，Client 挂到设置页的 `settings.section`（仅技能 / MCP 两个页签）。MCP 行写入 patch 后，由 Host 的 `hmr.runExclusive()` 调用 `hmr.reconcileProfile()` 在线重组；没有 HMR 或重组要求重启时，页面提示重启后生效。

产品侧由 `ui-brand-zharness` 的 `cordis.product.patch.yml` 插入，并禁用 `ui-plugin-manager`（侧栏「插件」与第三方插件安装入口一并隐藏）。操作反馈使用 Toast，不顶布局。

设置页将随包提供的技能标为「内置」。[企业 PPT 制作](skills/zj-ppt/SKILL.md)附带检查页数、空白页和占位文字的脚本。[数据分析](skills/zj-data-analysis/SKILL.md)附带只读的表格检查脚本。两项技能默认可由用户和模型调用。脚本在任务需要时通过现有工具执行，PPTX 需要 python-pptx，Excel 需要 openpyxl，CSV 只需 Python 标准库。

改完源码后执行：

```sh
pnpm --filter @deepseek-ai/dsh-client-ui-capabilities run bundle
```
