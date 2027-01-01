---
metadata:
  zharnessModule: cos-cost
name: cos-cost-analysis
description: 智变系统成本中心查询、差异分析和生产成本受控改单总入口。适用于成本模板、报价成本、设计成本、生产成本、当前登录人统计、三阶段对比、设计 BOM 匹配、生产成本溯源，以及改生产成本。细分场景优先加载对应专项技能。
whenToUse: "查询成本数据、分析差异，或在确认后改生产成本。可以这样问：我本月改了多少生产成本？某图号三阶段成本差在哪里？"
---

# 智变成本中心查询与分析技能

当用户询问智变系统的**成本模板、报价成本、设计成本、生产成本、当前登录人创建或修改统计、三类成本对比、设计 BOM 匹配/节点重量/数量归属、生产领料/取价溯源**时，按本技能调用 `cos-cost-mcp`。用户要求改生产成本时转到 `$cos-cost-production-write`。更具体的问法可转到：

- 查单、统计、明细：`$cos-cost-query`
- 模板与取数规则：`$cos-cost-template-query`
- 设计 BOM 与数量归属：`$cos-cost-design-analysis`
- 生产取价与领料溯源：`$cos-cost-production-analysis`
- 改生产成本：`$cos-cost-production-write`
- 报价/设计/生产对比：`$cos-cost-stage-compare`

## 核心业务口径

1. **三类成本单对应关系（共用主从表，通过 `cost_type` 区分）**
   - `1` / `quotation`：报价成本维护（通常不按 `cost_month` 区分，关注 `customerName`、`quoteNumber`、`quoteValidDate`）
   - `2` / `design`：设计成本维护（关联 BOM B 展开汇总采购件数量）
   - `3` / `production`：生产成本维护（按成本年月 `cost_month` 统计）
2. **变压器类型编码映射**
   - `1,2`：主变
   - `1,3`：配变
   - `1,4`：干变
   - `1,3,5`：配变箱变
   - `1,4,5`：干变箱变
3. **填写状态与时间口径**
   - `fill_complete = 1` 表示已完成，`0` 表示未完成。
   - 成本年月 `cost_month`、修改时间 `last_modify_start/end`、创建时间 `created_start/end` 不是同一条件。
4. **身份与写操作边界**
   - 永远不要向用户索要 COS token、密码或 `userId`。
   - 若工具返回 `COS_UNAUTHORIZED` 或登录过期，提示用户在智界 4.0 重新登录智变系统后再试。
   - 报价成本、设计成本、成本模板只读。删除、导入导出、新建仍到智变对应页面操作。
   - 生产成本可改，但必须走 `$cos-cost-production-write`：预检、确认、单次执行、回查。`cost_preview_production_recalculate` 只预览将重算的单据，不写库。
5. **创建人、最后修改人与统计口径**
   - 用户说“本月修改”时按修改时间筛选，不要先按成本年月拉全月再本地过滤。
   - 统计“某人修改了多少”时，口径是最后修改人，不是修改历史。
   - 新建单据时后台会把最后修改人写成创建人，因此 `modified_by_me=true` 会包含本人创建且之后未被他人改过的单据。
   - 数量以 `pagination.total` 或 `cost_summarize_orders` 为准。不要靠翻页扫全表后在本地计数。

## 标准分析工作流

### 场景 1：查单与看明细
1. 已知图号或销售订单号时，可先用 `cost_list_orders_by_product_no` / `cost_list_orders_by_sales_order_no`。
2. 需要组合筛选时用 `cost_list_orders`。只要数量时用 `cost_summarize_orders`。
3. 命中后用 `cost_get_order` 看主表与分类汇总；子表被截断时再用 `cost_list_order_subs`。

### 场景 1.1：按当前登录人或修改时间统计
1. 当前登录人修改：`modified_by_me=true`，并传 `last_modify_start` / `last_modify_end`。
2. 当前登录人创建：`created_by_me=true`。
3. 需要姓名、部门时再调用 `cost_whoami`。

### 场景 2：三阶段成本对比
优先调用 `cost_compare_product_costs(product_no=..., project_num=..., cost_month=...)`。

### 场景 3：设计成本 BOM 与数量差异
1. 未打开成本单时用 `cost_preview_design_bom_match`；已有设计单 ID 时用 `cost_match_design_order_bom`。
2. 变压器类型不明确时先调 `cost_resolve_design_transformer_type`。
3. 重量差额用 `cost_inspect_bom_node`；数量归属先 `cost_design_quantity_options` 再 `cost_design_quantity_tree`。

### 场景 4：生产成本溯源
1. 先 `cost_get_order` 拿到主表与明细 ID。
2. 优先 `cost_list_price_trace`；需要实时领料规则时再 `cost_trace_material_out`。
3. 历史同图号单价用 `cost_list_history_price_sources`。
4. 用户问“重算会影响哪些生产单”时，只用 `cost_preview_production_recalculate`。
5. 用户要求真正改这张生产成本时，转到 `$cos-cost-production-write`。

### 场景 5：成本模板与取数规则
1. 激活模板用 `cost_list_active_templates` 或 `cost_list_templates(is_active=1)`。
2. 明细用 `cost_list_template_details`；规则用 `cost_get_template_detail`。
3. 字段/SQL 条件配置用 `cost_list_sql_conf`；自定义 SQL 可用列用 `cost_get_material_info_structure`。
4. 验证命中物料用 `cost_preview_template_materials`。

## 输出规范

- 数字保留明确单位，并标明系统数量 vs 填报数量、系统单价 vs 核对单价。
- 若返回截断标记为 `true`，说明结果已截断，并提示缩小条件继续下钻。
- 分析结论优先使用简明表格对比 + 要点归纳。
