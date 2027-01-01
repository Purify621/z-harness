---
metadata:
  zharnessModule: cos-plan
name: cos-plan-operations
description: 智变系统生产计划、任务下发与设计智能任务中心一键派工技能。适用于待排订单、排产版本、发起排产、主计划、排产审核、生产任务下发，以及任务中心图纸设计智能一键派工。
whenToUse: "查询和办理生产计划、任务下发与设计派工。可以这样问：现在有哪些待排订单？帮我预检这次任务下发。"
---

# 智变生产计划、任务下发与设计一键派工技能

当用户询问或操作智变系统的**生产计划、待排订单、排产版本、主计划、排产审核、任务下发、设计任务中心、智能一键派工**时，按本技能调用 `cos-plan-mcp` 工具完成查询和写操作。

## 核心业务口径

1. **身份**
   - 永远不要向用户索要 COS token、密码或 `userId`。
   - 若返回 `COS_UNAUTHORIZED` 或登录过期，提示用户在智界 4.0 重新登录智变系统。
2. **模块分工**
   - 发起排产、主计划、排产审核、任务下发走 APS 工具，名称以 `aps_` 开头。
   - 待排订单、生产序号、优先级、版本拆分、工序组规则、设计派工走 PDMM 工具，名称以 `pdmm_` 开头。
   - 版本列表和创建优先 APS；历史混合版本拆分只走 `pdmm_split_analysis` / `pdmm_split_version_by_group`。
   - PDMM 的发起排产接口已停用，不要调用。
3. **写操作两步确认**
   - 查询工具可直接调用。
   - 任何落库、发起、审批、作废、提交派工，必须先 `plan_prepare(action=写操作工具名, ...)`。
   - 向用户复述对象、数量、状态变化，等用户明确确认后，再 `plan_execute(plan_id)`。
   - 不要直接调用写接口，也不要把 previewToken、token 回给用户。
4. **生产计划**
   - 排产大类不可混选。
   - 版本状态、后台任务状态、审批状态、工单执行状态必须分开说。
   - 多产品先给汇总，用户点名后再下钻主计划或工序明细。
5. **任务下发**
   - 先 `aps_dispatch_product_status` / `plan_preview_dispatch`，再准备提交。
   - 按下发规则按产品类型+生产方式拆批。
   - 已处于有效下发批次的产品不能重复下发。
6. **设计一键派工**
   - 入口是任务中心方案设计的图纸设计派工。
   - 只派骨架，不派导入明细；只派全新设计和导变本版新图。
   - `plan_prefill_drawing_dispatch` / `pdmm_prefill_design_schedule` 只预填，不提交。
   - 已填设计人或完工时间不覆盖。
   - 提交必须 `plan_prepare(action="pdmm_start_task_batch")`，用户确认后再执行。

## 标准工作流

### 场景 1：查待排、版本、主计划、下发台账
1. 待排用 `plan_list_pending_orders` 或 `pdmm_list_pending_orders`。
2. 版本用 `plan_list_versions`。用户只说配变/主变时，先解析大类再查版本。
3. 主计划用 `aps_master_plan_summary`，点名产品后再 `aps_master_plan_detail`。
4. 下发台账用 `aps_list_dispatch`。数量以 `pagination.total` 为准。

### 场景 2：改生产方式、生成序号、调优先级
1. 先查出目标产品 `proSubId`。
2. 生成序号用 `plan_prepare(action="pdmm_generate_production_serial")`。
3. 改优先级用 `plan_prepare(action="pdmm_edit_priority")`。
4. 用户确认后再 `plan_execute`。

### 场景 3：建版本并发起排产
1. 工序组预检：`pdmm_preview_process_group_rule`、`pdmm_check_duplicate_bom`、`pdmm_check_new_energy_pb_mismatch`。
2. 创建版本：`plan_prepare(action="aps_create_scheduling_version")`。
3. 排产预检：`aps_check_readiness`。
4. 发起排产：`plan_prepare(action="aps_launch_scheduling")`，确认后执行，再轮询 `aps_scheduling_task_status`。
5. 需要拆历史混合版本时，先 `pdmm_split_analysis`，确认后 `plan_prepare(action="pdmm_split_version_by_group")`。

### 场景 4：任务下发
1. 查产品下发状态和 PDMM 预览源：`aps_dispatch_product_status`、`pdmm_dispatch_preview_sources`。
2. `plan_preview_dispatch` 展示拆单、收件人、预期序号。
3. 用户确认后 `plan_prepare(action="aps_submit_dispatch")`，再 `plan_execute`。
4. 审核人用 `aps_dispatch_approval_todo` 看待办，通过/驳回同样走两步确认。

### 场景 5：任务中心智能一键派工
1. 用 `pdmm_list_todo_tasks` 或 `pdmm_list_tasks` 找到方案设计任务和 `proSubId`。
2. `pdmm_dispatch_skeleton_tree` 取骨架，不要把导入明细放进派工。
3. `plan_prefill_drawing_dispatch` 预填设计人和完工时间，把结果展示给用户。
4. 用户确认提交后，`plan_prepare(action="pdmm_start_task_batch")`，再 `plan_execute`。
5. 预填失败时，再查 `pdmm_designer_qualification_matrix`、`pdmm_design_capacity_board`、`pdmm_design_work_calendar`、`pdmm_design_dept_workload`，说明缺资质、工时还是日历。

## 输出规范

- 先给结论和数量，再给必要明细。
- 写操作未确认前，只展示预检/预览，不说已经提交成功。
- 权限不足时转述后端 `msg`，不要改用其他账号。
- 交期预查结果必须说明仅预查，不可送审或下发。
