---
metadata:
  zharnessModule: cos-sc
name: warehouse-receipt-query-template
description: 查询采购入库单列表、精确入库单和物料明细，受控打开当前页面的入库单只读详情或固定报表预览，并解释RK单号、ERP单号、到货单、采购单及ERP状态。用户按创建人、供应商、库区或状态查询入库单，询问最近未过账或已过账单据，提供RK、ERP、DH、采购单号查询明细，要求打开同一入库单详情，或预览进货单、采购入库单报表时使用。
whenToUse: "查询采购入库单列表、明细和 ERP 状态。可以这样问：最近有哪些未过账入库单？这个 RK 单号对应哪张采购单？"
---

# 仓储入库单查询模板

仅使用企业 MCP 的 `warehouse_receive_search` 和
`warehouse_receive_detail`。不得索取令牌、拼装鉴权头或绕过 MCP 请求 SC。

## 查询规则

- 按创建人查询且未指定状态时，调用 `warehouse_receive_search`，传入
  `creator_name` 和 `scope="all"`。
- 查询最近未过账入库单时，传入 `scope="unposted"`，保持创建时间倒序。
- 查询已过账入库单时，使用已过账范围，不得混入未处理状态。
- 用户提供 RK、ERP、DH 或采购单号时，调用 `warehouse_receive_detail`。工具会
  在未过账和已过账记录中匹配并返回物料行。

## 解释编号和状态

- RK 单号对应智变 `ordernumber`。
- `JBKJ-1530-*` 一类编号是 ERP 入库单号。
- DH 单号是到货单号；本地采购单号通过 `sourceordernum` 关联，ERP 采购单号通过 `purchaseordernumber` 关联。
- “未过账”包含未处理、`create`、`approve`、`dispost`，不等于都可直接过账。
- 空值、`null` 或 `0` 表示未处理；`create` 表示待审批；`approve` 表示待过账；
  `post` 表示已过账；`dispost` 表示已撤销过账。

## 输出模板

```text
RK单号 | ERP单号 | 标题 | 采购单 | 到货单 | 供应商
创建人 | 创建时间 | 当前状态 | 允许操作 | 物料摘要
```

使用工具返回的 `status_label` 和 `allowed_operations`，不得根据中文显示标签自行
推断操作资格，不得执行任何 ERP 写操作。

用户希望在当前 ERP 页面查看同一入库单时，可调用
`canvas_ui fill_warehouse_receive_filter`，按 ERP 入库单号、智变 RK 单号、采购
单号、到货单号、供应商或允许状态填充并查询。该动作只同步页面条件；不得把列表
查询当作提交、审批、过账或撤销操作。

`warehouse_receive_detail` 成功返回精确入库单后，用户要求直接查看详情时，可调用
`canvas_ui open_warehouse_receive_detail`。必须把工具返回的主记录 `id` 原样传入
`record_id`，并可把同一结果的 RK 单号和 ERP 入库单号一并传入校验。不得推测、
展示或要求用户提供内部 ID。动作只在当前列表精确匹配唯一记录并调用页面既有只读
详情；当前页未找到、ID 重复或单号不一致时停止，可建议先筛选到该记录，不得模糊
点击、打开编辑态或执行任何 ERP 操作。

用户明确要求预览报表时，可对同一精确记录调用
`open_warehouse_receive_print_preview`。`receipt_print_template=inbound` 表示进货单，
`warehouse_receipt` 表示采购入库单；只打开预览，不执行打印，不得调用任意报表地址。
