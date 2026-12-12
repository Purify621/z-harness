# @deepseek-ai/dsh-client-ui-capabilities

智界产品内置的 Skills / MCP 管理页：Host 提供 `/dsh-plugin-capabilities/*` 路由，Client 挂到设置页的 `settings.section`（仅技能 / MCP 两个页签）。

产品侧由 `ui-brand-zharness` 的 `cordis.product.patch.yml` 插入，并禁用 `ui-plugin-manager`（侧栏「插件」与第三方插件安装入口一并隐藏）。操作反馈使用 Toast，不顶布局。

改完源码后执行：

```sh
pnpm --filter @deepseek-ai/dsh-client-ui-capabilities run bundle
```
