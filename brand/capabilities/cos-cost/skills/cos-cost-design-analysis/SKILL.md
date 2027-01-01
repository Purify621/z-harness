---
metadata:
  zharnessModule: cos-cost
name: cos-cost-design-analysis
description: 按图号或设计成本单核对 BOM 匹配、节点重量差额和数量归属。用户询问设计成本为什么对不上、哪些采购件没匹配、某节点重量差多少、人工数量和 BOM 数量差异时使用。
whenToUse: "核对设计成本的 BOM 匹配、重量差额和数量归属。可以这样问：这个图号设计成本为什么对不上？哪些采购件没匹配？"
---

# 设计成本只读分析技能

设计成本分析全部只读，不得拉取并回写 BOM 数量。

## 选择工具

- 不打开成本单、按图号预览匹配：`cost_preview_design_bom_match`。同一图号多产品时先让用户确认 `proSubId`。
- 已有设计成本单 ID：`cost_match_design_order_bom`。
- 图号对应的设计变压器类型不唯一时：`cost_resolve_design_transformer_type`。
- 节点自制件/采购件重量差额：`cost_inspect_bom_node`。
- 数量归属：先 `cost_design_quantity_options`，再 `cost_design_quantity_tree`。

## 输出要求

先报匹配率、未匹配分组数和未归类采购件数。分组较多时用 `only_unmatched=true`。重量结论区分自制件重量、采购件汇总重量和未覆盖差额。
