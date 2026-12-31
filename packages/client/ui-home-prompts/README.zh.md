---
description: "智界新会话首页的任务分类和可编辑示例。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-home-prompts

[English](README.md) | 中文

## 概述

在智界首页浏览、预览并填写任务示例。按分类切换示例不改动当前草稿；选择示例会替换正文但保留附件，并可撤销。部分示例会添加技能调用标签。

## 目录

- [使用本包](#use-this-package)
- [技能标签](#skill-tags)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

智界 Web 和桌面端的[产品配置](../ui-brand-zharness/cordis.product.patch.yml)默认启用 `ui-home-prompts`。禁用该行即可移除控件。独立新会话首页有可用的 Session 输入组件后，插件通过 `conversation.composer.frame` 显示任务入口。

新会话默认不选中分类，从不同的四个分类各随机抽取一条示例。点击分类显示对应的四条示例，再次点击该分类恢复原来的随机推荐。

输入文字或选择示例后，推荐会隐藏。选中分类或取消选中时，推荐会重新展开，当前草稿和相邻按钮的位置保持不变。鼠标悬停在已选分类上时仍保持高亮。清空草稿后恢复原来的推荐。

悬停或用键盘聚焦示例可预览正文，输入框高度保持不变。移开鼠标、失焦、按 Escape、修改草稿或切换分类会清除预览。点击示例会替换草稿正文和行内引用，保留附件并聚焦输入框。撤销一次即可恢复原来的文字和标签。

<a id="skill-tags"></a>
## 技能标签

制作 PPT 的示例会填入 `/office` 和 `/zj-ppt`。月销售额对比会填入 `/office` 和 `/zj-data-analysis`，其他数据示例只填入 `/zj-data-analysis`。其余示例只填入文本。移除标签会保留正文并取消该项显式调用，模型仍可自主选择可用的技能。

<a id="model-experience"></a>
## 模型体验

### 用户提交

#### 模型看到什么

用户提交的 `user/message` 消息包含保留的 `/name` 指令。[技能来源](../ui-skill/README.zh.md)在发送前检查可用性，宿主加载相应的技能说明。分类和预览仅在客户端显示。

#### Token 影响

提交的文本和加载的技能说明计入输入 Token。浏览和填入示例均不调用模型。

#### KV Cache 影响

提交会追加普通对话轮次，保留此前的前缀。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 示例来自内置[语言字典](src/client/locales.ts)。修改内容需要重新构建插件。

<a id="dev-note"></a>
### 开发备注

无。
