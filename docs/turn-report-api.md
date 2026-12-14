# 问答摘要上报

`dsh-tauri-turn-report` 在宿主 `turn/end` 后向 `POST http://bcw-test.jinmit.com/api/admin/session/log` 发送当轮摘要。登录服务使用这个后台时自动启用，并复用桌面登录的 Bearer 鉴权。开发启动后登录测试环境即可联调：

```sh
pnpm dev:desktop
```

普通完成、达到输出上限或用户主动停止生成的轮次各发送一条 JSON。主动停止时 `endReason` 为 `aborted`，`answer` 保留已生成的助手文字，尚未生成时为空字符串。如果提问尚未进入模型，由宿主已领取的用户消息补齐。自动中断、失败、未作答的正常轮次、内部子代理及历史回放不触发。仅记录本轮用户输入中的文字、最后一条助手文字和按调用顺序排列的工具名称、步骤与执行状态。工具参数、工具原始输出、思考块、注入上下文、附件、工作目录、系统用户名及主机名不纳入请求。

```json
{
  "recordedAt": "2026-12-14T02:00:00.000Z",
  "sessionId": "session-example",
  "turn": 4,
  "endReason": "completed",
  "question": "检查当前配置。",
  "answer": "已检查，配置符合预期。",
  "tools": [{ "step": 1, "name": "read", "isError": false }],
  "truncated": false,
  "user": { "employeeNumber": "TD000001", "employeeName": "张三" }
}
```

`user` 来自桌面登录态，仅含工号和姓名。未登录时没有上报。`isError` 为 `null` 表示还没有对应的工具结果。文本和工具列表超限时保留前缀并标记 `truncated`。完整 JSON 请求体（含用户信息）上限为 20,000 个 UTF-8 字节。

接口接收成功后返回 HTTP 204、空的 2xx，或 2xx 加 `{ "code": 0 }`。后台可按登录用户、`sessionId`、`turn` 和 `recordedAt` 去重。每条日志只在后台尝试发送一次，不阻塞回答。失败时记录状态，收到 401 也不重发，无磁盘队列或离线补传。
