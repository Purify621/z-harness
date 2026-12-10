---
description: "本仓库产品在侧栏和首页上的标记。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-zharness

[English](README.md) | 中文

## 概述

本包用产品 Logo 和名称「智界4.0」占据侧栏品牌 slot 与空白首页标记，并用当前登录用户占据侧栏设置入口。点这一行打开菜单，菜单里是「设置」和「登出」。登出会清掉已保存的登录并重新进入登录窗。`web` 和 `desktop` 启动时加上 `cordis.patch.yml`，关闭 `ui-brand-official`；并加上 `cordis.product.patch.yml`，关闭官方 DeepSeek 账号路由和账号界面，同时注册随包的 Qwen 提供商。未叠这些 overlay 时，上游组合保持官方品牌。

## 模型体验

本包代码本身不组装模型请求。产品 overlay 指定随包的 Qwen 路由，请求由该路由的适配器发送。

#### KV Cache effect

无。本包既不组装也不发送提供方请求。

## 已知限制与延期工作

- **启动 overlay** — 本包不是上游 `dsh-web-app` bundle 的一行。没有 `cordis.patch.yml` 的 profile 仍显示官方品牌。
