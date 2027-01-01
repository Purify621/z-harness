---
metadata:
  zharnessModule: cos-cost
name: cos-cost-template-query
description: 查询主材成本模板、模板明细、供应商、字段/SQL 条件配置和命中物料。用户询问当前激活模板、某会计分类怎么取数、某行圈了哪些物料、自定义 SQL 有哪些字段时使用。
whenToUse: "查询主材成本模板、取数规则和命中物料。可以这样问：当前激活的成本模板是哪个？这行圈了哪些物料？"
---

# 成本模板只读查询技能

仅查询成本模板维护页面对应数据，不得新增、修改、删除模板或重生成 SQL。

## 选择工具

- 模板列表：`cost_list_templates`；当前激活：`cost_list_active_templates`。
- 按 ID / 名称取模板头：`cost_get_template` / `cost_get_template_by_name`。
- 模板明细：`cost_list_template_details`；按会计分类或品名：`cost_list_template_details_by_account_category` / `cost_list_template_details_by_product_name`。
- 单行完整规则：`cost_get_template_detail`。
- 该明细供应商：`cost_list_template_suppliers`，`template_info_id` 是模板明细主键。
- 字段选项 `conf_type=1`、SQL 条件 `conf_type=2`：`cost_list_sql_conf`。
- 自定义 SQL 可用列：`cost_get_material_info_structure`。
- 按当前条件预览命中物料：`cost_preview_template_materials`。
- 参与生产成本计算的会计分类：`cost_list_account_categories`。

## 输出要求

先说明模板名称、是否激活、利用率计算方式，再按会计分类列出材料类别、单位和是否计入成本。解释取数规则时区分条件拼接、条件组和自定义 SQL。
