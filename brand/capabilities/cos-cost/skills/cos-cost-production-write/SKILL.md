---
metadata:
  zharnessModule: cos-cost
name: cos-cost-production-write
description: 在智界内受控修改生产成本：改明细数量和核对单价、填报完成、撤销完成、重算、补充取价、拉取领料数量。用户要求改生产成本、保存、完成、重算或拉领料时使用。
whenToUse: "在确认后修改生产成本明细、完成、重算或拉取领料。可以这样问：把这张生产成本单的数量改掉并重算。"
---

# 生产成本受控写操作技能

只改生产成本。报价成本、设计成本、成本模板仍只读。一次只处理一张单、一个动作。必须先预检、完整展示、取得确认，再单次执行并回查。

## 取得准确对象

1. 优先使用生产成本单 ID。没有 ID 时用图号，必要时再加成本年月和批次号。
2. 匹配到多张单时先列出候选，不得擅自挑一张。
3. 已填报完成的单据不能保存、补价或拉领料。先撤销完成，再改。

## 选择动作

- 改数量、核对单价、总价、备注：`cost_prepare_production_update` → `cost_execute_production_update`
- 填报完成：`cost_prepare_production_complete` → `cost_execute_production_complete`
- 撤销完成：`cost_prepare_production_revoke` → `cost_execute_production_revoke`
- 重算一张单：`cost_prepare_production_recalculate` → `cost_execute_production_recalculate`。未说明方式时用 `keep`。
- 补充取价：`cost_prepare_production_supplement_price` → `cost_execute_production_supplement_price`
- 拉取领料数量：`cost_prepare_production_pull_material_out` → `cost_execute_production_pull_material_out`

只问会影响哪些单、尚未要求执行时，继续用 `cost_preview_production_recalculate`。

## 确认后执行并回查

1. 预检有阻塞项或没有 `planId` 时停止，不得执行。
2. 向用户展示图号、批次、成本年月、当前完成状态、将改的字段和副作用，询问是否确认当前计划。
3. 只有用户明确确认当前计划后，才调用匹配的 execute 工具，且只传 `planId`。
4. 执行后必须调用 `cost_readback_production_write`。只有写入受理且回查一致，才能说已完成。
5. 返回 `outcome_unknown` 或回查不完整时，只再回查，不得重试旧计划。
6. 不得把保存、完成、重算串成一次操作。要走多步就确认多次。
