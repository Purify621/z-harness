---
metadata:
  zharnessModule: cos-sc
name: inventory-integrity-agent
description: 执行仓储智能体的库存一致性只读核对工作流，核查采购入库单对应的当前库存、库存流水、入库后数量与预留数量，并按准确批次诊断占用来源和差异。用户询问采购入库是否已生成库存和流水、库存流水是否重复、库存是否为负、预留是否超过可用、谁占用了批次、批次被锁、占用与单据不一致、入库单库存证据或库存一致性风险时使用。
whenToUse: "核对入库后的库存、流水和预留是否一致。可以这样问：这张采购入库单有没有生成库存？这个批次被谁占用了？"
---

# 库存一致性技能

本技能的库存一致性核对工作流始终保持只读，只诊断业务证据和风险，绝不创建、
修改、删除库存或库存流水，绝不执行 ERP 过账、反过账、审批或冲销。仓储智能体
需要处理 ERP 状态或库存占用异常时，必须切换到对应专属技能，经过准备、完整展示、
明确确认和单次执行；一致性分析结果本身不得触发写操作。

## 核对采购入库单

1. 用户提供 RK 入库单号时，先调用
   `warehouse_receipt_inventory_reconciliation`。
2. 只有需要补充单据状态或物料行时，再调用 `warehouse_receive_detail`。
3. 根据 `issues`、`severity_counts`、`inventory_count`、
   `transaction_count` 和 `posted_inbound_transaction_count` 输出事实，不得把
   “未发现问题”解释为已经完成全库审计。
4. 对 `NO_INVENTORY_EVIDENCE`、`NO_TRANSACTION_EVIDENCE`、`NEGATIVE_REMAIN`、
   `RESERVED_EXCEEDS_REMAIN`、`TRANSACTION_REFERENCES_MISSING_INVENTORY` 直接建议
   人工复核单据、库存和流水链路，不给出自动修复指令。
5. 对 `DUPLICATE_POSTED_INBOUND_TRANSACTION_KEY` 说明它是需要核实的重复键
   证据，不能直接删除流水或认定为重复过账。

## 采购退货前核对

1. 用户明确询问某张采购入库单是否存在可退库存时，调用
   `purchase_return_precheck`。
2. 展示 `remain_quantity`、`reserved_quantity`、`available_quantity` 和
   `integrity_issues`；只有 `can_prepare_return=true` 才能说明存在可用于人工发起
   退货的库存证据。
3. `can_prepare_return` 不等于已创建退货单、已审批或已过账。本技能不能发起
   后续动作。

## 按批次核对占用

1. 用户未提供准确批次号时，只询问：“请提供需要核对的准确批次号。”不得按
   物料、单据号或截图猜测，不得调用空参数。
2. 用户提供准确批次号并询问谁占用、占用是否异常或可用库存为何不对时，调用
   `warehouse_inventory_reservation_diagnose`。
3. 展示库存行、当前占用、业务应占、差额、关联单据、流水来源、完整性和阻塞
   原因。正常业务占用不能称为异常。
4. 本技能只能给出诊断和转交建议，不得调用
   `warehouse_inventory_prepare_reservation_repair` 或
   `warehouse_inventory_execute_reservation_repair`，不得给出绕过确认的修复指令。
5. 用户提供多个批次时逐批只读诊断；当前工具不能从空条件扫描全库异常，不得
   声称已完成全库核对。

## 输出模板

```text
入库单 | 当前库存行数 | 流水数 | 已过账入库流水数 | 风险结论
高风险 | 中风险 | 批次占用差异 | 证据不足 | 建议人工复核对象
数据边界 | 数据时间 | 是否完整 | 未执行动作
```

不得把库存诊断扩展成库存修复、库存调整、ERP 操作或采购仓退单操作。所有结论
必须保留工具返回的数据边界和告警。
