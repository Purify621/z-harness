---
metadata:
  zharnessModule: cos-cost
name: cos-cost-query
description: 按图号、销售订单号、批次、客户、成本年月、创建人、最后修改人和修改时间查询报价/设计/生产成本单，并统计命中数量。用户询问有哪些成本单、某图号成本、我本月改了多少、未完成单据或某张单明细时使用。
whenToUse: "查询报价、设计、生产成本单及数量。可以这样问：查询我本月修改过的生产成本单。帮我查某个图号的设计成本。"
---

# 成本单查询技能

查询仍只用 `cos-cost-mcp` 的成本单查询工具。用户要求改生产成本时转到 `$cos-cost-production-write`。不得删除或导入。

## 选择工具

- 组合筛选列表：`cost_list_orders`。`cost_type` 为 1 报价、2 设计、3 生产。
- 只要数量：`cost_summarize_orders`，口径与列表相同。
- 已知图号：`cost_list_orders_by_product_no`。
- 已知销售订单号：`cost_list_orders_by_sales_order_no`。
- 看一张单：`cost_get_order`；只要子表：`cost_list_order_subs`；单行明细：`cost_get_order_sub`。
- 检查是否已有同图号/批次/类型单据：`cost_check_order_exists`。
- 当前登录人：`created_by_me` / `modified_by_me`，不要向用户索要 `userId`。需要姓名时再调 `cost_whoami`。

## 时间口径

- `cost_month` 是成本年月。
- `last_modify_start/end` 是最后修改时间。用户说“本月修改”时用这一组。
- `created_start/end` 是创建时间。
- 数量以 `pagination.total` 或汇总工具返回值为准，不要翻页后本地计数。

## 输出要求

先报命中总数，再列图号、批次、成本年月、填写状态、创建人、最后修改人和最后修改时间。多张候选时先列出识别字段，不要擅自挑一张当唯一结果。
