---
metadata:
  zharnessModule: cos-cost
name: cos-cost-production-analysis
description: 追溯生产成本系统数量、系统单价、领料退料和历史同图号价格，并预览将重算的生产单。用户询问某行单价从哪来、领了多少、历史价格能否参考、重算会影响哪些单时使用。真正改单转到生产成本受控写操作技能。
whenToUse: "追溯生产成本单价、领退料和历史价格。可以这样问：这一行单价从哪来？重算会影响哪些生产单？"
---

# 生产成本分析技能

本技能只做溯源和预览。用户要求执行重算、补价、拉取领料或改数量单价时，转到 `$cos-cost-production-write`。不得改挂溯源或同步 MES 明细。

## 选择工具

- 先用 `cost_list_orders` 或 `cost_get_order` 定位生产成本单。生产成本通常要带 `cost_month`。
- 已保存取价溯源：`cost_list_price_trace`。
- 实时领料、退料和采购入库加权平均价：`cost_trace_material_out`。需要 `pro_sub_id`、`transformer_type`、`template_id`、`line_template_id`。
- 同图号已完成历史价格：`cost_list_history_price_sources`。
- 预览将重算哪些生产单：`cost_preview_production_recalculate`。这不是执行重算。真正重算一张单走 `$cos-cost-production-write`。

## 输出要求

区分填报数量/单价与系统数量/单价。溯源结果说明领料、退料和取价规则。预览重算时明确告诉用户尚未改库。
