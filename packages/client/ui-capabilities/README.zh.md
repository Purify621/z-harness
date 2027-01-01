---
description: "在智界产品设置页管理技能与 MCP 服务。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-capabilities

[English](README.md) | 中文

## 概述

在智界设置中浏览、导入、编辑和停用技能，管理 MCP 服务器及连接状态。产品能力从只读资源加载，个人技能可以复制后编辑。配置变化由宿主重组，必要时页面提示重启。

## 目录

- [使用本包](#use-this-package)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

智界产品内置的 Skills / MCP 管理页：Host 提供 `/dsh-plugin-capabilities/*` 路由，Client 挂到设置页的 `settings.section`（仅技能 / MCP 两个页签）。MCP 行写入 patch 后，由 Host 的 `hmr.runExclusive()` 调用 `hmr.reconcileProfile()` 在线重组；没有 HMR 或重组要求重启时，页面提示重启后生效。

产品侧由 `ui-brand-zharness` 的 `cordis.product.patch.yml` 插入，并禁用 `ui-plugin-manager`（侧栏「插件」与第三方插件安装入口一并隐藏）。操作反馈使用 Toast，不顶布局。

产品配置启用 `product` 后，管理器只加载启用模块，并读取 [brand/capabilities](../../../brand/capabilities/README.zh.md)，从只读目录挂载业务技能，并注册使用当前登录凭据的 MCP。智变系统技能按模块和技能名记住禁用状态。内置服务器按服务名记住停用状态，同名手动配置优先。内置 MCP 使用更短的重连预算和 8 秒启动超时；失败后页面显示可读原因，单行测试只更新该行。内置技能不提供打开目录，可复制为带 `-personal` 后缀的个人技能后再编辑。副本会改写自身技能名和 `$` 调用引用。技能列表在关联 MCP 未就绪时单独提示服务状态。

设置页将随包提供的技能标为「内置」。[企业 PPT 制作](skills/zj-ppt/SKILL.md)附带检查页数、空白页和占位文字的脚本。[数据分析](skills/zj-data-analysis/SKILL.md)附带只读的表格检查脚本。两项技能默认可由用户和模型调用。脚本在任务需要时通过现有工具执行，PPTX 需要 python-pptx，Excel 需要 openpyxl，CSV 只需 Python 标准库。

技能页支持列表和卡片视图、来源与调用状态筛选、页内查看和批量开关。切换工作区时保留原列表直到加载成功，分别记住筛选和滚动位置。技能详情支持复制手动调用指令和预览默认模型目录摘要。使用时机参与 AI 的技能选择，具体可用性取决于会话配置。停用按本机技能文件路径记录在 `$DSH_HOME/dsh-plugin-capabilities/disabled-skills.json`，对共享该注册表的工作区生效。批量操作先验证全部条目，再一次写入。重新启用沿用文件中的调用权限。旧版已写入文件的权限不会被自动改写。

技能来源过滤在同名项优先级裁决和按名称直接查找之前生效。外部来源默认关闭，可按目录启用，而不导入其他应用的工具或登录。来源偏好及成功调用次数和时间分别保存在插件状态目录下的 `sources.json` 和 `usage.json`，后者不保存技能正文。来源视图保留列表搜索、滚动位置和焦点，遵循减少动态效果的偏好，支持选择目录或 Markdown 文件；浏览器通过 ZIP 暂存上传文件或目录（上传前最多 1,000 个文件、32 MiB）。详情视图的正文可滚动。模块及其 MCP 依赖独立于个人偏好控制调用：停用或被覆盖的服务会锁定关联技能，重新启用依赖后恢复原有选择。参见[模块打包](../../../brand/capabilities/README.zh.md)。

技能页在选择「智变系统」后可按业务模块筛选。列表按当前筛选隐藏已经明确的来源前缀。MCP 页汇总已连接、重连中和异常数量，并按状态显示测试连接或重新连接。

MCP 的粘贴、手动配置和导入在同一页内切换。单个 JSON 配置可格式化，解析并核对后保存。关闭设置或切换设置栏目时可选择保留未保存的草稿。列表显示最近一次读取的运行状态，连接或重连期间自动刷新。测试连接会按正在运行的配置建立独立连接并列出工具，本地命令会另启进程。未启动、已停用或被覆盖的配置不能测试。

改完源码后执行：

```sh
pnpm --filter @deepseek-ai/dsh-client-ui-capabilities run bundle
```

<a id="model-experience"></a>
## 模型体验

### 技能与工具目录

#### 模型看到什么

`ctx.skills` 提供启用的技能；使用说明影响模型选择。启用的 MCP 服务提供其工具。设置页本身不发送对话消息。

#### Token 影响

只有后续模型请求携带的技能说明或工具描述计入输入 Token；浏览设置不会发起模型请求。

#### KV Cache 影响

修改可用技能或工具可能改变后续请求的目录内容，不改写之前的对话记录。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 无法直接编辑内置产品技能；连接测试可能另启本地进程，且真实服务授权取决于部署配置。

<a id="dev-note"></a>
### 开发备注

无。
