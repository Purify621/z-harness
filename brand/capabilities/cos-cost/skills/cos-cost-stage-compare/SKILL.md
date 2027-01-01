---
metadata:
  zharnessModule: cos-cost
name: cos-cost-stage-compare
description: 按产品图号对比报价、设计、生产成本的总金额和分项差异。用户询问某图号报价和设计差多少、生产比设计高在哪些材料、三阶段成本对比时使用。
whenToUse: "对比同一图号的报价、设计、生产成本。可以这样问：这个图号报价和设计差多少？生产比设计高在哪些材料？"
---

# 三阶段成本对比技能

优先调用 `cost_compare_product_costs`。缺少图号时先询问，不要用模糊项目名代替图号直接下结论。

## 步骤

1. 确认 `product_no`，可选 `project_num`、`cost_month`。
2. 调用 `cost_compare_product_costs`。
3. 输出三阶段总金额，以及设计减报价、生产减设计、生产减报价。
4. 列出差异最大的会计分类/材料类别，区分数量变化和单价变化。
5. 若某阶段有多张同图号单据，说明本次默认选中的单据，并列出其余单据 ID。

需要下钻某一阶段明细时，再调用 `cost_get_order`。
