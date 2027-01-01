---
metadata:
  zharnessModule: cos-order
name: cos-work-order
description: 查询 COS 生产工单与执行证据，办理领退料、BOM 数量变更和审核、ERP 同步、产品报工与撤销、结单、撤回及半完工拆单。用于用户需要在智界客户端中分析或处理具体工单业务时。
whenToUse: "查询和处理生产工单、领退料、报工和结单。可以这样问：这张工单现在什么进度？帮我预检这张工单的领料。"
---

# COS 工单

使用 `cos-order` MCP 服务提供的 `order_*` 工具。凭据从当前 COS 登录会话传递，不向用户索要 token，不让用户手工填写 userId。当前客户端模型负责理解和分析，MCP 负责读取事实及调用现有业务流程。

## 找到正确工单

1. 用 `order_list` 按工单号、产品图号、名称或车间查询。列表可能模糊匹配，有多个候选时让用户确定。
2. 后续使用返回的工单主表 `id`，不要将工单号当成 id。用 `order_get` 核对完整工单号、状态、当前版本和产品。
3. 物料通过 `order_materials` 获取。BOM 行以 `id` 定位，同一编码可以有多个项次；退料以出库明细 `id` 定位。

## 先准备，再执行

所有写业务都走 `order_prepare_*` → `order_execute`。

- 展示 prepare 返回的工单号、动作、受影响明细、数量与单位、仓库/批次、前后差异和 effect。不要只问“确认吗”而不说明内容。
- 在得到这次具体操作授权后才调用 `order_execute(preview_id, confirmed=true)`。用户前文已经明确授权同一工单、同一明细与数量时，可以直接执行，无需反复确认。缺少批次、数量或理由码时先补齐必要信息。
- prepare 不创建业务单，不能将其描述为已提交。execute 返回接口原始结果；只有结果中有单号才引用单号。领料申请成功不表示已出库，退料申请成功不表示已入库，变更审核通过不表示 ERP 已完成。
- 执行后按相关查询核实。预览一次有效、默认15分钟，服务重启后失效。网络超时先查记录，避免自动再次提交。此初版采用对话确认，不是独立审批平台。

## 常用业务

| 用户意图 | 查询与准备 |
| --- | --- |
| 分析进度、延期、物料问题 | `order_evidence` 汇集现状；细查 `order_tasks`、`order_records` |
| 正常/超额领料 | `order_materials`、`order_records(normal_applications/over_applications)` → `order_prepare_requisition`，传 BOM 行 id、明确数量；超额用 beyond=true |
| 正常/超额退料 | `order_records(normal_outbound_batches/over_outbound_batches)` → 用户选择批次 → `order_prepare_return`，传出库明细 id、数量、理由码 |
| 修改 BOM 行需求数量 | `order_get`、`order_materials` → `order_prepare_change`，传行 id、变更后总量、理由码与说明；服务保留未修改行 |
| 审核/驳回变更 | `order_changes(review_status="2")`、`order_change_detail` → `order_prepare_action(approve_change/reject_change, {history_id})` |
| ERP 变更 | 审核后查工单状态 → `order_prepare_action(erp_change_create/erp_change_approve/erp_change_create_approve, {})` |
| ERP 创建、审核、发出 | `order_prepare_action(erp_create/erp_approve/erp_issue/erp_create_approve_issue, {})`，最后一项会连续执行三步，要在确认时说清 |
| 撤回未出库领料申请 | `order_prepare_action(withdraw_applications, {material_codes:[...]})`，明确指定编码 |
| 产品报工/撤销 | `order_records(report_status)` → `order_prepare_action(report/cancel_report, {batch_numbers:[生产序号...]})` |
| 修改工单备注 | `order_prepare_action(update_remark, {remark, remark_specs})`，仅传要修改的非空项 |
| 结单 | `order_prepare_action(finish, {finish_remark})` |
| 撤回工单 | `order_prepare_action(withdraw, {})`，说明会调用现有撤回流程，涉及未出库申请和 ERP |
| 半完工拆单 | `order_split_preview` → 满足 canExecute 后 `order_prepare_action(partial_split, {finish_remark})` |

通过 `order_options(change_reason/return_reason/unit)` 查询实际理由码和单位。理由候选明确匹配用户意图时可回填实际 enCode/fullName；存在歧义时让用户选择，不能根据文字臆造编码。详细口径见 [业务细节](references/business-notes.md)。

## 生产协调回答

回答以“当前结论 → 具体证据 → 下一步操作”组织：引用工单号、实际数量/单位、工序节点、计划日期、状态来源。给出最优先的2～3项可执行动作，说明需要哪方处理、可以直接办理什么。没有事实支撑时不编造延期原因、负责人、产能上限或完成预测。

例如不要仅说“建议核实进度与数据完整性”；应说“工单 X 的工序 Y 仍在进行中，计划完成日 Z 已过；正常申请 A、已出库 B，需先查对应出库明细，确定是待发料还是待执行”。证据不足则准确说明缺少哪条记录。

当前工具处理的是产品层面的报工，工序任务开完工、人员派工、质检审批仍使用原系统。新增/替换 BOM 物料、手工创建新工单、修改计划日期没有在此版开放，不能声称已经操作成功。
