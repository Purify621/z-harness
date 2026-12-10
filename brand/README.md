# 智界4.0 品牌层

这份目录是相对上游 DeepSeek Harness 的产品品牌。Agent Loop、模型、MCP、Skill、Plugin、Subagent 和工具权限不在这里改。

`product.json` 是显示名、标语、安装包名和应用 ID 的来源。`services.json` 是业务系统根地址和随包模型密钥。`logo.png` 是方形图形标。界面插件在 `packages/client/ui-brand-zharness`，启动 `web` 和 `desktop` profile 时自动叠加上去，并关掉官方品牌插件。

上游升级后保留本目录和该插件，再看侧栏、首页标记、欢迎页、关于、托盘和 Windows 安装包。系统提示里的 DeepSeek Harness 保持原样。命令和协议仍是 `dsh`。仓库内 npm 包名仍是 `@deepseek-ai/dsh-*`。

打包桌面应用时，存在 `product.json` 就会使用这里的安装名 `zharness`、显示名和 Logo。未设置 `DSH_DESKTOP_APP_ID` 时应用 ID 用 `app.zharness.desktop`。
