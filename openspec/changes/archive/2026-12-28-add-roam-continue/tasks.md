# Tasks

## 1. 插件与契约

- [x] 1.1 在 `plugins/continue/` 建立 `package.json`、`plugin.json`、`plugin.ts`、`tsconfig.json` 和 `contract.ts`，配置身份、依赖、检查脚本和 read/send 契约；运行 `pnpm install` 核对 `pnpm-lock.yaml` 与包类型检查结果。

## 2. Worker 状态和执行

- [x] 2.1 实现 `plugins/continue/eligibility.ts`，用同目录 `eligibility.test.ts` 验证模型最终失败（含必要压缩重启超限）、两类停止标识匹配及错配、普通 abort、缺失起点、分页跨越 reset 与有证据的运行内 handoff、忙碌和重试、无失败、缺模型、重置与其他非目标原因。
- [x] 2.2 在 `plugins/continue/worker.ts` 注册会话对象及权限，绑定主会话快照和变更观察；用 `worker.test.ts` 验证初始中断、切换和释放、只读拒写、子会话及关闭后不可执行。
- [x] 2.3 在同一 Worker 事务重验标识后调用原生继续，扩展 `worker.test.ts` 验证双端并发仅一次成功、新运行后旧请求失效（含再次失败）、已有排队消息原生参与且不插入提示；运行 `pnpm --filter @xzzpig/pi-roam-continue test`。

- [x] 2.4 在包测试中用锁定 Durable 的实际状态转换覆盖失败后空闲 reset、afterFailedRun: continue 同提交启动后继运行并成功，确认保留旧失败时订阅和重开均无旧入口且事务拒绝旧点击；验证阻塞压缩失败归为 model_error，非仅构造顶层 reason。

## 3. Web 入口与说明

- [x] 3.1 在 `plugins/continue/web.tsx` 和 `messages.ts` 实现发送键旁的按需按钮；以 `web.test.tsx` 验证状态和权限控制、请求期间禁用、拒绝后重新同步、无草稿提交或清空，运行包测试和类型检查。
- [x] 3.2 更新根 `README.md` 插件索引，在 `plugins/continue/README.md` 说明默认开启及影响、Stop 来源和必要压缩失败、证据不足不显示，对照规格核查触发条件、切换模型后操作、队列与草稿区别及不支持的场景；运行 `pnpm check:plugins` 和 `pnpm dev:check`。

- [x] 3.3 将 `plugins/continue/messages.test.ts` 纳入包 test，验证 en、zh-Hans 键集、非空文案、参数完整及英语回退，运行包 test。

## 4. 联调

- [x] 4.1 通过 `pnpm dev --isolated` 独立实例及 `pnpm dev:plugins --isolated`（所有实例管理均加 --isolated） 核实加载；用可控模型响应验证不可重试、自动重试耗尽、用户 Stop、其他 Agent 经 SessionControl.stop 停止目标主会话、无 Stop 的 abort 和正常结束（普通 abort 负例：保持模型运行，用联调夹具直接调用 Durable Conversation.abort，断言 runFailure.reason 为 aborted 且无同轮 StopsDoc 标记，不模拟模型返回 aborted），核对继续前后记录与模型输入无额外提示、草稿不变，切换英语、简体中文和未覆盖语言验证界面、介绍与共享错误回退及草稿不变，恢复原语言；检查窄屏、明暗主题和键盘操作。
- [x] 4.2 在独立实例验证刷新、切换模型、第二端进入仍可继续，任一端继续或发新消息后旧入口失效；核实排队输入遵循宿主行为，最后运行 `pnpm verify` 并记录失败或未验证项。
