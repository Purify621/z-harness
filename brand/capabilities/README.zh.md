# 智变系统内置能力

[English](README.md) | 中文

`capabilities.json` 中的 `enabled` 决定模块是否参与构建和启动。启用的模块位于同名目录下，`manifest.json` 中的 `id` 与目录名一致。清单包括名称、版本和至少一种能力。可只提供 `skills` 或 `mcp`，也可以同时提供两种。

| 模块 | 服务名 | 技能数 | 服务路径 |
| --- | --- | ---: | --- |
| 成本中心 | cos-cost | 7 | 18008/mcp |
| 供应链 | cos-sc | 27 | 18009/mcp |
| 产品模块 | cos-product | 1 | 18010/mcp |
| 设备管理 | cos-equ | 6 | 18011/mcp |
| 工单 | cos-order | 1 | 18024/mcp |
| 生产计划 | cos-plan | 1 | 18012/mcp |

## 新增或更新

1. 将业务项目的 `skills` 目录复制到对应模块，保留每个技能的 `SKILL.md`、`agents/openai.yaml` 和参考文档。`openai.yaml` 提供中文 `display_name` 和 `kind`（`query`、`analysis` 或 `write`）。`SKILL.md` 应填写 `whenToUse`。目录名与技能名一致，技能名称在启用模块间唯一。本版只收录 Markdown 和 YAML 普通文件。不要复制项目根目录、部署文件、令牌、客户数据或数据库配置。
2. 参照 [成本中心清单](cos-cost/manifest.json) 配置模块。技能目录使用 `./skills` 并启用自动发现。服务器使用 Streamable HTTP，`endpoint` 引用 [services.json](../services.json) 的 `mcpEndpoints` 或不含凭证的补充配置 [mcp-endpoints.json](../mcp-endpoints.json) 中的键，补充键不得与原有键重复。每个服务名须唯一。`toolLoading` 可选 `on-demand` 或 `eager`。
3. 在总清单登记模块。更新模块版本。执行 `pnpm --dir packages/client/ui-capabilities bundle` 校验清单，执行 `pnpm --dir packages/client/ui-capabilities test:host` 检查分发内容，再通过仓库根目录的 `zharness.ps1 pack` 打包。安装包使用仓库中的资源快照，不读取开发机的外部项目。

## 按模块打包

仅在 `brand/capabilities/capabilities.json` 的 `packages` 数组中以 JSON 布尔值设置开关。启用模块的清单不接受未知字段（包括 `enabled`），未登记的目录不会纳入打包。执行 `.\zharness.ps1 pack --print` 可预览模块选择以及技能与 MCP 数量。安装包将所选端点合并到服务配置，仅包含启用模块的清单、资源和所引用的端点；若全部模块停用，分发模块列表与 MCP 端点均为空。个人技能和手动配置仍可使用。打包流程会依据已捕获的不可变快照检查每个暂存文件及最终的 `win-unpacked/resources/brand`，拒绝残留或被更改的输出。重试时请使用干净的打包输出目录。

## 运行与升级

桌面端从安装资源的 `brand/capabilities` 加载，开发态使用仓库的品牌目录。设置页中的「智变系统」来源支持查看、停用和复制为个人技能，无法直接改写模块，也不打开内置技能目录。个人副本使用带 `-personal` 后缀的新名称，避免被同名内置技能覆盖，并改写副本中对该技能自身的 `$` 调用引用。禁用偏好按模块及技能名、服务器名保存在本机配置目录。用户已有同名 MCP 时优先使用手动配置，包括已停用的配置。删除手动配置后，内置服务在配置重载或重启时恢复。内置 MCP 启动超时 8 秒，最多重连 3 次；预算用尽后每 30 秒再试一次，页面可立即重连。

MCP 使用登录凭据引用 `${credential:COS_TOKEN}`，缺少凭据时等待登录。部署方应限制服务地址的修改权限。当前配置为内网 HTTP，令牌和业务内容均未经 TLS 加密。上线前建议配置可信 HTTPS 地址。技能说明不授予业务权限，写操作仍须遵守服务端授权、预检和确认要求。

### 模块与技能依赖策略

带 MCP 的模块在技能 frontmatter 中声明 `metadata.zharnessModule`。个人副本保留归属元数据；已排除模块的副本不得列出或调用。旧版索引通过名称和经过 LF 换行标准化的文件 SHA-256 指纹匹配历史副本；已知但未标记的过时副本会隐藏，独立的同名个人技能仍可使用。依赖项停用或被同名项覆盖时，关联技能变为只读，不能单项或批量重新启用。解除依赖限制后恢复已有个人偏好。连接重试和等待登录状态仅改变状态提示；这种关联不替代服务端授权。
