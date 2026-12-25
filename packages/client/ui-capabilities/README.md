# @deepseek-ai/dsh-client-ui-capabilities

智界产品内置的 Skills / MCP 管理页：Host 提供 `/dsh-plugin-capabilities/*` 路由，Client 挂到设置页的 `settings.section`（仅技能 / MCP 两个页签）。MCP 行写入 patch 后，由 Host 的 `hmr.runExclusive()` 调用 `hmr.reconcileProfile()` 在线重组；没有 HMR 或重组要求重启时，页面提示重启后生效。

产品侧由 `ui-brand-zharness` 的 `cordis.product.patch.yml` 插入，并禁用 `ui-plugin-manager`（侧栏「插件」与第三方插件安装入口一并隐藏）。操作反馈使用 Toast，不顶布局。

产品配置启用 `product` 后，管理器读取 [brand/capabilities](../../../brand/capabilities/README.md)，从只读目录挂载业务技能，并注册使用当前登录凭据的 MCP。智变系统技能按模块和技能名记住禁用状态。内置服务器按服务名记住停用状态，同名手动配置优先。内置 MCP 使用更短的重连预算和 8 秒启动超时；失败后页面显示可读原因，单行测试只更新该行。内置技能不提供打开目录，可复制为带 `-personal` 后缀的个人技能后再编辑。副本会改写自身技能名和 `$` 调用引用。技能列表在关联 MCP 未就绪时单独提示服务状态。

设置页将随包提供的技能标为「内置」。[企业 PPT 制作](skills/zj-ppt/SKILL.md)附带检查页数、空白页和占位文字的脚本。[数据分析](skills/zj-data-analysis/SKILL.md)附带只读的表格检查脚本。两项技能默认可由用户和模型调用。脚本在任务需要时通过现有工具执行，PPTX 需要 python-pptx，Excel 需要 openpyxl，CSV 只需 Python 标准库。

技能页支持列表和卡片视图、来源与调用状态筛选、页内查看和批量开关。切换工作区时保留原列表直到加载成功，分别记住筛选和滚动位置。技能详情支持复制手动调用指令和预览默认模型目录摘要。使用时机参与 AI 的技能选择，具体可用性取决于会话配置。停用按本机技能文件路径记录在 `$DSH_HOME/dsh-plugin-capabilities/disabled-skills.json`，对共享该注册表的工作区生效。批量操作先验证全部条目，再一次写入。重新启用沿用文件中的调用权限。旧版已写入文件的权限不会被自动改写。

技能页在选择「智变系统」后可按业务模块筛选。列表按当前筛选隐藏已经明确的来源前缀。MCP 页汇总已连接、重连中和异常数量，并按状态显示测试连接或重新连接。

MCP 的粘贴、手动配置和导入在同一页内切换。单个 JSON 配置可格式化，解析并核对后保存。关闭设置或切换设置栏目时可选择保留未保存的草稿。列表显示最近一次读取的运行状态，连接或重连期间自动刷新。测试连接会按正在运行的配置建立独立连接并列出工具，本地命令会另启进程。未启动、已停用或被覆盖的配置不能测试。

改完源码后执行：

```sh
pnpm --filter @deepseek-ai/dsh-client-ui-capabilities run bundle
```
