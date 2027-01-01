---
metadata:
  zharnessModule: cos-sc
name: warehouse-manager-agent
description: 执行仓储智能体的只读治理工作流，汇总采购入库积压、老化、状态分布、入库库存与流水一致性证据、准确批次的占用来源和差异及采购仓退前风险。用户询问仓储例会、入库积压、最老待办、待审批待过账、批次被锁、谁占用了批次、占用与单据不一致、库存流水异常、库存一致性或仓储管理决策时使用。
whenToUse: "汇总入库积压、批次占用和库存一致性风险。可以这样问：仓储例会要看哪些积压？哪些批次被锁住了？"
---

# 仓储治理技能

本技能的仓储治理简报工作流始终保持只读，只能查询、分类和提出人工复核建议；
不得准备或执行 ERP 操作，不得创建采购仓退单，不得修改库存、库存流水或入库单
状态。仓储智能体进入 ERP 操作或库存占用修复工作流时，必须切换到对应专属技能，
完成准备、完整展示、明确确认和单次执行；治理分析结果本身不得触发写操作。

## 构建仓储治理简报

1. 用户按仓库和物料关键词询问库存时，加载 `$warehouse-inventory-query` 并调用
   `warehouse_inventory_search`；库存查询保持只读。
2. 调用 `warehouse_inbound_queue` 获取未完成入库单的状态分流。
3. 调用 `warehouse_receive_aging_queue` 按未过账积压时长列出
   `under_24h`、`24_to_48h`、`48_to_72h`、`over_72h` 和 `unknown`。
4. 对最老、最紧急或存在争议的 RK 单号调用
   `warehouse_receipt_inventory_reconciliation`；必要时用
   `warehouse_receive_detail` 补充单据和物料证据。
5. 需要评估采购退货前的可用库存时，调用 `purchase_return_precheck`。它只说明
   可用量和数据风险，不能发起退货。
6. 用户询问占用来源或占用差异但未提供准确批次号时，只询问：“请提供需要核对
   的准确批次号。”不得按物料、单据号或截图猜测，不得调用空参数。
7. 取得准确批次号后调用 `warehouse_inventory_reservation_diagnose`；只展示证据并
   转交仓储人员处理。多个批次逐批诊断，不能从空条件扫描或声称已核对全库。
8. 将“入库流程积压”和“库存/流水一致性异常”分开统计，不得把一次单据核对
   结果扩大为全库准确率。

## 风险处理边界

- `NO_INVENTORY_EVIDENCE`、`NO_TRANSACTION_EVIDENCE`、负库存或预留超量，只能
  建议人工复核入库单、库存和流水链路。
- `DUPLICATE_POSTED_INBOUND_TRANSACTION_KEY` 是疑似重复证据，不能据此自动
  删除流水或认定已重复过账。
- 管理简报不得调用 `warehouse_receive_prepare_*` 或
  `warehouse_receive_execute_*`。
- 不得调用 `warehouse_inventory_prepare_reservation_repair` 或
  `warehouse_inventory_execute_reservation_repair`。

## 输出模板

```text
仓储积压：待提交 / 待审批 / 待过账 / 异常阻塞
老化风险：各老化区间 | 最老RK单 | 当前状态 | 建议处理岗位
一致性风险：缺库存证据 / 缺流水证据 / 数量异常 / 疑似重复键
退货前风险：可用库存行 | 数据完整性问题
今日管理动作：事实证据 | 建议处理方 | 期望完成时间
数据边界：数据范围 | 数据时间 | 完整性 | 未执行动作
```

不得执行任何业务状态改变或库存修复。
