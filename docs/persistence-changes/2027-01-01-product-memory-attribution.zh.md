---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2027-01-01-product-memory-attribution

[English](2027-01-01-product-memory-attribution.md) | 中文

## 概述

为以现有用户消息上下文快照记录的参考性已保存事实增加 product-memory 来源类型。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2027-01-01-product-memory-attribution
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "d0a18e687e10a782f54315b10297d87a8534353e8d7a5c0613fbfcf36ca05f07"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "375a749bf17b0190ad12205c15f424dacda0e1b6e7c64fadbb0965ef932eb1d3"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "30a2d42574e4d21f3db0494437f70eaf8c2668fa999da704e385ea6c702d3be2"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "0699261a12962457980c9468412030e6a38da8e8cc39b02046035de9cbb645a9"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

已有消息和来源联合类型的原有分支保持不变。已发布的 V4 读取器接受未废弃的生产者自有来源类型，即使未安装对应生产者，也会在用户消息、开发者消息、收件箱插入和标题请求消息中保留其 JSON 元数据。因此恢复带 product-memory 的日志会保留原始文本及快照分段；它不授权工具调用、不触发数据库修改，也不需要新的事件封装格式，旧读取器无需记忆数据库即可派生已记录的消息。新读取器照常接受旧记录。记忆召回去重只检查自己的来源；关闭记忆停止新增召回，而不是删除已经记录的历史上下文。

<a id="verification"></a>
## 验证

已发布 V4 编解码器和来源准入测试、产品记忆存储宿主测试实际 22/22 通过，覆盖用户/开发者两种角色的精确 product-memory 快照、四个来源槽位、旧账号数据库迁移、账号及项目隔离和过期修改拒绝。运行时适配后，无真实密钥的 Chromium 与模拟模型产品冒烟测试通过，覆盖确认保存、新会话召回、实际记录的来源分段及关闭新召回。

<a id="dev-note"></a>
## 开发备注

无。
