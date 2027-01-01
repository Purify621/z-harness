---
metadata:
  zharnessModule: cos-product
name: cos-product-lifecycle
description: 智变系统产品全生命周期只读查询与追溯技能。适用于按产品序列号、生产序号、工单号查询产品台账、生产、物料、质检、售后、CRM工单、召回影响和多维统计。
whenToUse: "按序列号、生产序号或工单号追溯产品台账、生产、质检和售后。可以这样问：这个序列号现在走到哪一步？有没有售后或召回记录？"
---

# 产品全生命周期追溯技能

当用户询问智变系统的**产品序列号、生产序号、工单追溯、物料批次、质检、售后、CRM工单、客户已售台数、召回影响**时，按本技能调用 `cos-product-mcp` 提供的只读工具完成分析。

## 强制规则

1. 单产品追溯先调用 `product_search` 解析产品；汇总统计直接调用对应统计工具；产品序列号、生产序号、工单号、出库单号和销售订单号不能互相替代。
2. 命中多个产品时要求用户选择，不能默认取第一条。
3. 生产和物料查询前先调用 `product_work_order_tree`；指定工单必须属于返回的工单树。
4. 物料结果以领料出库明细为行粒度，同一物料来自两个出库单时必须保留两行。
5. 批次链先读取 `inventorySourceType` 再解释来源。`PURCHASE_RECEIPT` 按当前批次 -> 父批次 -> 根批次 -> 库存 -> 采购入库 -> IQC -> 采购订单 -> 供应商解释；`FINISHED_PRODUCT_IN` 按当前批次 -> 父批次 -> 根批次 -> 库存 -> 半成品入库 -> 来源工单IPQC -> 来源工单/生产序号解释，不得虚构采购链路。
6. 物料编码、当前批次、根批次是准确过滤，不得改用模糊搜索。
7. IQC 使用根批次；当前产品IPQC/FQC使用当前工单号和产品生产序号；半成品来源IPQC必须使用 `finishedProductInbound` 中的来源工单号和半成品生产序号。
8. 质检任务必须保留 `inspectionTaskRef`、检验类别、检验时间、检验人员、结论和 `reportCategory`。报告类别只能是固定的 `IQC`、`IPQC` 或 `FQC`，具体模板由 ERP 前端受控映射，模型不得拼接 URL。
9. 严格区分 `complete=false`、`FAILED`、`NOT_FOUND` 和没有记录，不能把下游服务异常解释为无数据。
10. 严格保留 `exact`、`batch_shared`、`inferred`、`unavailable` 的追溯精度。
11. 召回分析必须说明依据是历史追溯快照，不等于实时库存。
12. 永远不要向用户索要 COS token、密码或 `userId`；连接已自动携带当前登录人的 COS 令牌。若工具返回 `COS_UNAUTHORIZED` 或登录过期，明确提示用户在智界 4.0 重新登录智变系统后再试。
13. 询问“谁做的产成品入库”、“谁创建的入库单”时，先用工单号精确解析产品并确认工单树，再调用 `product_production_trace`。人员只能取 `inboundCreatorName`，不得将申请人、报工人或其他操作人当作入库单创建人。
14. `FINISHED_PRODUCT_IN` 表示该物料由半成品入库形成库存，IQC来料检验不适用；回答必须引用 `finishedProductInbound.documentNo`、来源工单号和生产序号，并读取 `sourceIpqcQueryStatus` 和 `sourceIpqcInspections`。`FAILED` 不得解释为无IPQC，`FOUND` 时必须引用IPQC单号、工序、检验员和结论。
15. 询问“卖给某客户多少台某类产品”时直接调用 `product_customer_sales_summary`。`customer_name` 必须使用准确客户公司名称，产品类别放入 `product_keyword`；回答必须引用 `totalUnits`、`countBasis`、实际筛选条件和可用的 `productBreakdown`，并说明撤销销售出库的数据不计入。
16. 分页结果分别读取 `total`、`currentPage`、`pageSize`、`hasMore`；总台数取 `totalUnits` 或召回的 `totalProducts`，不把当前页长度或 `totalRelations` 当台数。`complete` 表示数据来源完整程度，`hasMore` 表示下一页；回答“全部明细”时读至 `hasMore=false`，工具预算不足时说明已读范围。
17. 时间线按 `history_type` 与起止日期分页；`planned=1` 为未来里程碑，不表述为已经发生。档案分页只包含元数据，正文问题先说明未提供正文。
18. `product_service_history` 的 ALL 分别返回维保和服务分页；部件操作使用 PARTS 和同一产品服务单的 `recordRef`。本地服务、CRM工单和生命周期事件是不同数据集，不相加当作故障次数。
19. CRM 默认 EXACT，按明确产品绑定查询；仅用户需要候选工单时使用 CUSTOMER_MODEL。逐条说明 `matchBasis`，候选仅为客户加型号关联，不断言属于某一序列号。详情的 `record_ref` 取同一产品工单结果；NCR为同步状态，附上 `ncrLastSyncTime`。
20. 数量对账先查工单树，再用 `product_material_reconciliation`；`differenceQty=netConsumedQty-batchAllocatedQty`。PASS只是账面数量一致。不同单位或不同物料不相加；采购入库和IQC来源数量不认定为单台消耗。
21. 聚合日期字段必须跟业务一致：产品按交付日期，服务统计按报修日期；注明实际起止日期和筛选条件。质保为查询日计算值，unknown表示缺失或异常日期。`maintenance_overdue=true` 表示最新维保记录的下次维保时间已过，不是故障预测。
22. 服务时长是有效完成记录的自然经过小时，引用 `durationSampleCount`；登记费用引用 `costSampleCount` 和 `costBasis`，空值表示未登记，不能报为零费用或产品利润。
23. 不确定能力时先读 `product_capabilities`；它是代码能力清单，不是在线检测。当前未接通的实时库存、财务利润、文档正文、实时NCR审批、全版本质检明细和预测能力，明确说明所缺来源。
24. 质检以工单分页：current_page 加 limit，逐页读取 processedWorkOrders、totalWorkOrders、hasMore；inspectionCount 只是本页检验概要数。物料谱系以明细行分页：current_page 加 page_size；同一物料的不同出库明细保留为不同记录。
25. 铭牌扫码使用 `product_scan` 和准确生产序号；同一生产序号多台时全部列出。快照目录用 `product_trace_snapshots`，只引用元数据，不把快照当作实时状态。跨产品CRM统计用 `product_crm_work_order_page`，只包含明确绑定授权产品的工单。质量异常提报用 `product_crm_quality_reports`，`record_ref` 取同一产品CRM结果。
26. 本技能及 MCP 工具全部为只读分析，不创建、同步或修改产品、CRM、NCR 或快照数据。

## 工具路由

- 身份确认：`product_whoami`。
- 基础识别：`product_search`、`product_lifecycle_overview`、`product_scan`。
- 客户已售台数：`product_customer_sales_summary`；客户/型号/项目/生命周期/质保/交付月分组：`product_analytics`。
- 到期质保、逾期维保与筛选明细：`product_search`；本地服务类型/状态/处理人/月度统计：`product_service_analytics`。
- 生产链：`product_work_order_tree`、`product_production_trace`、`product_trace_snapshots`。
- 物料链：`product_material_lineage`；数量差异：`product_material_reconciliation`。
- 质量链：`product_quality_trace`。
- 售后与档案：`product_service_history`、`product_document_catalog`；CRM工单与详情：`product_crm_work_orders`、`product_crm_work_order_detail`、`product_crm_work_order_page`、`product_crm_quality_reports`。
- 能力发现：`product_capabilities`。
- 影响分析：`product_recall_impact`、`product_trace_health`。

回答产成品入库创建人时，必须同时引用 `workOrderNo`、`inboundNo` 和 `inboundCreatorName` 作为证据；`inboundNo` 或 `inboundCreatorName` 缺失时明确说明数据不完整，不得猜测。

所有答复使用中文，并引用产品序列号、工单号、出库单号、根批次、采购单号或检验任务号作为证据。
