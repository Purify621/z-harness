# 智界4.0 品牌层

[English](README.md) | 中文

本目录管理智界 4.0 的产品标识、服务环境和[内置业务能力](capabilities/README.zh.md)。业务清单和技能随产品分发，加载、连接、鉴权和工具权限仍由应用与插件负责。

`skill-sources.json` 控制默认来源：启用内置、个人和工作区来源，停用外部应用和用户级 `.agents/skills`。技能来源设置可以启用全部或指定的外部技能，偏好仅保存在本机。将 `external.allowUserOverride` 设为 false 后，会强制采用 `external.defaultEnabled`。业务模块仍由 `capabilities/capabilities.json` 管理。

`product.json` 是显示名、标语、安装包名和应用 ID 的来源。`services.json` 是业务系统根地址和随包模型密钥。`logo.png` 是方形图形标。界面插件在 `packages/client/ui-brand-zharness`，启动 `web` 和 `desktop` profile 时自动叠加上去，并关掉官方品牌插件。

上游升级后保留本目录和该插件，再看侧栏、首页标记、欢迎页、关于、托盘和 Windows 安装包。系统提示里的 DeepSeek Harness 保持原样。命令和协议仍是 `dsh`。仓库内 npm 包名仍是 `@deepseek-ai/dsh-*`。

打包桌面应用时，存在 `product.json` 就会使用这里的安装名 `zharness`、显示名和 Logo。未设置 `DSH_DESKTOP_APP_ID` 时应用 ID 用 `app.zharness.desktop`。

本机启动和打包用仓库根目录的 `zharness.ps1`（或 `pnpm zharness -- <命令>`）。PowerShell 里执行 `.\zharness.ps1 dev` 或 `.\zharness.ps1 pack`。`dev` 执行 `pnpm run dev:desktop`。`pack` 打未签名的 Windows 安装包，版本号是根目录和 `apps/desktop` 共同的产品版本加上本机日期和当天序号，例如产品版本 `0.3.0-alpha.1` 在 2026-12-15 第一次打包为 `0.3.0-alpha.1.20261215.1`，同一天再打为 `0.3.0-alpha.1.20261215.2`。序号记在 `apps/desktop/.desktop-build/pack-record.json`，并会看本机已有安装包文件名。产品版本本身不改。要换前缀时，把这两处 `package.json` 的 `version` 改成同一个新值，下一次打包从新前缀的 `.日期.1` 开始。`pack --print` 预览将要使用的版本号、纳入和排除的业务模块以及技能与 MCP 数量，不实际打包。打包成功后最后三行是 `version`、安装包 `sha256`（全大写）和文件路径，便于粘贴。已安装的桌面端在启动、回到前台和大约每 10 分钟时，用登录令牌查询 COS 上更新的智界版本；有新版本时侧栏账号行出现更新按钮，点下去才后台下载，下完后再确认重启。未登录和开发态不探测。
