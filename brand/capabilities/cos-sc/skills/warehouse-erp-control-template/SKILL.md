---
metadata:
  zharnessModule: cos-sc
name: warehouse-erp-control-template
description: 通过准备、展示计划、用户明确确认和单次执行流程，安全处理一个采购入库单ERP状态变更。用户明确要求入库单提交、审批、重新审批、过账、重新过账、撤销审批、撤销过账、取消ERP创建或批量处理一种入库动作时使用；用户要求到货单启批并点收、接收结案、撤销批次、上架、全部处理或指定项次/批次处理时，必须转到对应到货作业流程，不得将其误判为ERP状态或库存占用修复。
whenToUse: "在确认后变更一张采购入库单的 ERP 状态。可以这样问：把这张入库单提交审批。这张入库单过账。"
---

# 仓储 ERP 操作控制模板

每次只处理用户明确要求的一种业务动作。每个执行工具都会改变业务或 ERP
状态，不得推断用户确认，不得串联多个状态变更。

启批并点收、接收结案、撤销批次和上架都不是采购入库单 ERP 状态变更，也不是库存占用修复。遇到这些
意图时切换到 `$warehouse-operations-agent` 中的对应到货作业流程：

- 批量启批并点收使用 `warehouse_receive_prepare_start_batch` 和
  `warehouse_receive_execute_start_batch`；确认前展示可能创建 IQC 任务的副作用。
- 单个启批并点收使用 `warehouse_receive_prepare_start_and_accept_single` 和
  `warehouse_receive_execute_start_and_accept_single`。
- 整单结案使用 `warehouse_receive_prepare_close_receive` 和
  `warehouse_receive_execute_close_receive`；物料结案使用
  `warehouse_receive_prepare_close_receive_details` 和
  `warehouse_receive_execute_close_receive_details`。
- 撤销批次使用 `warehouse_receive_prepare_revoke_batch` 和
  `warehouse_receive_execute_revoke_batch`；确认前展示撤销已点收批次可能删除 IQC
  检验任务的副作用。
- 上架使用 `warehouse_receive_prepare_putaway` 和
  `warehouse_receive_execute_putaway`；仓库编码必填，确认前展示会创建采购入库单并
  触发 ERP 创建。

每个到货作业以准确到货单号或送货单号二选一定位单据；送货单号不能唯一定位时要求
用户提供到货单号。未指定项次/批次时只选择该到货单当前动作所需状态的全部记录；
指定项次/批次时只处理指定范围。各动作分别准备、分别确认、分别执行，不得自动串联。启批并点收
成功后不得自动上架；撤销成功后不得自动重新启批并点收或上架；上架成功后不得自动提交、审批或过账。

## 选择动作

| 用户意图 | 准备工具 | 执行工具 | 所需状态 |
| --- | --- | --- | --- |
| 提交 | `warehouse_receive_prepare_submit` | `warehouse_receive_execute_submit` | 未处理 |
| 审批/重新审批 | `warehouse_receive_prepare_approval` | `warehouse_receive_execute_approval` | `create`；精确 `disapprove` 可能符合 |
| 过账/重新过账 | `warehouse_receive_prepare_posting` | `warehouse_receive_execute_posting` | `approve` 或 `dispost` |
| 撤销审批 | `warehouse_receive_prepare_revoke_approval` | `warehouse_receive_execute_revoke_approval` | `approve` |
| 撤销过账 | `warehouse_receive_prepare_revoke_posting` | `warehouse_receive_execute_revoke_posting` | `post` |
| 取消 ERP 创建 | `warehouse_receive_prepare_cancel_creation` | `warehouse_receive_execute_cancel_creation` | `create` |

不得用相近动作替代用户意图。“上架”不等于“提交、审批或过账”；“过账”不包括
自动提交和审批；“撤销审批”不包括先撤销过账。

## 准备和确认

1. 优先传入精确 `order_number`；仅在用户明确要求批量操作时使用批量过滤条件。
2. 调用匹配的准备工具。
3. 展示操作名称、计划编号、过期时间、可执行和阻塞数量，以及每个 RK 单号的
   当前状态、计划动作和阻塞原因。
4. 用户看到完整计划后，要求对该计划作出明确确认。最初的操作请求不是确认。
5. 确认后，只调用匹配的执行工具并传入该 `plan_id`。

计划绑定当前用户、有效期短且只能使用一次。计划过期、已使用或单据状态变化
时，必须重新准备、重新展示、重新确认。

执行调用只允许一次。出现 `outcome_unknown=true`、`manual_review_required=true`、
上游超时、连接断开或写成功后回查失败时，不得自动重试、不得新建相同计划继续
执行。先调用 `warehouse_receive_detail` 只读回查原入库单当前状态；仍不明确时
保留单号、动作、计划号和错误码转人工复核。

## 输出执行结果

```text
RK单号 | 初始状态 | 目标动作 | 成功/失败 | 最终状态 | 错误信息
```

不得隐藏部分失败或自动重试。提交被阻塞时说明缺少的表单信息；审批被阻塞时
说明审批人权限；未知状态停止处理并要求人工复核。不得展示内部 ID、令牌或原始
上游响应。

只有执行结果成功且只读回查达到目标状态后，才可调用
`canvas_ui refresh_current_page` 刷新当前入库列表。页面刷新不是业务写入，也不能
用于判断写操作是否成功。
