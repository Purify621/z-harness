---
metadata:
  zharnessModule: cos-sc
name: warehouse-inbound-triage-template
description: 将采购入库积压按需提交、待审批、待过账、重新过账和异常阻塞进行分流，并按老化区间排序。用户询问仓库今日待办、未处理入库单、待审批、待过账、撤销后待处理、入库单积压、仓储班前会或哪个入库单卡住时使用。
whenToUse: "按状态和老化分流采购入库积压。可以这样问：仓库今天有哪些未处理入库单？哪张入库单卡最久？"
---

# 仓储入库待办分流模板

该模板只生成只读待办，不执行 ERP 操作。

## 构建队列

1. 调用 `warehouse_inbound_queue` 生成积压队列；可按 `creator_name`、
   `supplier_name` 或 `site_no` 过滤。
2. 调用 `warehouse_receive_aging_queue` 查询积压时长。
3. 按 `over_72h`、`48_to_72h`、`24_to_48h`、`under_24h`、`unknown`
   的顺序排列。
4. 使用 `queue_counts`、`status_counts`、`status_label` 和
   `allowed_operations`，不得自行推断状态或补造创建时间。

## 分流规则

- 未处理：需补齐资料并提交。
- `create`：待审批；当前用户还必须位于 `todoApproverId`。
- `approve`：待过账。
- `dispost`：待重新过账。
- `disapprove`：精确单据可以进入重新审批预检。
- `post`：已完成，通常不进入未处理积压队列。
- `delete` 或未知：异常阻塞，转人工复核。

## 输出模板

```text
需补资料并提交 | 待审批 | 待过账/重新过账 | 异常或未知状态
```

每条展示：

```text
老化区间 | RK单号 | ERP单号 | 采购单 | 到货单 | 供应商
创建人 | 创建时间 | 当前状态 | 候选下一步 | 阻塞原因
```

末尾输出各状态和老化区间数量，以及最紧急的三个交接事项。除非用户另外明确
要求执行某个动作，否则不得调用准备或执行工具。
