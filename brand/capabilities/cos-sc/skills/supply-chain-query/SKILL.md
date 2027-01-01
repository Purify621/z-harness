---
metadata:
  zharnessModule: cos-sc
name: supply-chain-query
description: 按工单、物料、据点、批次、物控计划和采购单做供应链只读查询，覆盖工单追溯、库存批次、物控缺料、在途、待办和审批实例。用户询问工单领了多少、物料在哪个仓、物控计划缺什么、采购交期、待办数量或单据卡在谁那里时使用。
whenToUse: "按工单、物料、批次和采购单做只读查询。可以这样问：这张工单领了多少料？这个物料在哪个仓？"
---

# 供应链只读查询技能

仅使用企业 MCP 的 `sc_` 查询工具。不得锁库、释放、过账、同步、重建快照或推送通知。
列表查询必须带分页，缺少单号、物料编码、据点、批次号或计划编号时先询问。

## 选择工具

- 工单物料从请购到出库的链路，调用 `sc_work_order_material_trace`。
- 多张工单的领料、出库、退料数量，调用 `sc_work_order_material_progress`。
- 物控计划列表、详情、待办、异常、锁库清单、采购跟踪、齐套单据和物料清单，分别调用
  `sc_mc_order_search`、`sc_mc_order_detail`、`sc_mc_order_todo_summary`、
  `sc_mc_order_exception_center`、`sc_mc_order_lock_inventory`、
  `sc_mc_order_purchase_tracking`、`sc_mc_order_kit_documents`、`sc_mc_order_bom_tree`。
  详情查询不得触发自动运算或自动导入。
- 物控批次现存、占用和锁量，调用 `sc_mc_inventory_batches` 或 `sc_mc_inventory_analyze`。
- 按据点、批次或物料仓库查库存，调用 `sc_inventory_by_site`、`sc_inventory_by_lot`、
  `sc_inventory_occupied_docs`、`sc_inventory_fifo_batches`。
- 采购交期、送货预计到货和入库过账数量，调用 `sc_purchase_pre_delivery_dates`、
  `sc_send_expect_arrive_times`、`sc_receive_post_info`。
- 当前用户待办和审批卡点，调用 `sc_todo_summary`、`sc_approver_flow_instance`。

## 输出要求

答复使用中文，保留工具返回的数据时间。不得把只读查询结果表述为已经锁库、过账或完成审批。
