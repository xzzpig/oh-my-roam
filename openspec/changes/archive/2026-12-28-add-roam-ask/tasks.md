# Tasks

## 1. 独立派生

- [x] 1.1 按 docs/upstream.md 核对干净工作树、目标空缺、MIT 与设计指定提交；仅在取得本地 subtree 提交授权后导入 plugins/ask/，对照原始树确认基线与署名完整。
- [x] 1.2 配置 subtrees/ask.json、独立身份、默认关闭、工作区依赖与检查脚本、根锁及格式排除，更新 plugins/ask/README.md 的来源、启停与原版切换说明；在根 README.md 插件表添加入口，确认链接打开本仓库 plugins/ask/README.md 而非上游安装页；运行 pnpm check:plugins、pnpm check:upstreams 和 pnpm audit:fork-divergence，核对每项差异。

- [x] 1.3 新增 scripts/prepare-upstreams.mjs 并更新 docs/upstream.md；在 scripts/prepare-upstreams.test.mjs 使用隔离 Git 仓库及模拟获取验证无记录、全命中、多条仅补缺失、非法来源、取回或复核失败，断言只按锁定 SHA 获取且无 remote 或工作树变化。
- [x] 1.4 将准备入口接入 .github/workflows/ci.yml 和 scripts/release.mjs 的发布验证前；从最初缺少原对象的干净检出确认直接审计失败、准备后审计通过、重复准备不再获取，本地 pnpm verify 不触发准备。以模拟发布检查顺序和失败中断，不实际发布。

## 2. 请求和答复

- [x] 2.1 在 plugins/ask/contract.ts、questions.ts、ask-result.ts 实现等长可空行与两种模式，更新 test/ 的契约用例，验证四种题型、空行、越界索引、重复选项与非法组合。
- [x] 2.2 接入 worker.ts，更新工具说明、结果摘要与 README 的提交语义；用结果测试对照部分与空提交、仅备注、未选项备注过滤、混合澄清、无备注解释及取消，确认已答保留和追问范围。配置工具专属 outputLimits，测试两种模式的最大题量、最长输入和高转义内容仍为单行且 UTF-8 不超过 16 MiB；在隔离 Roam 实例通过真实 harness 调用工具并让测试模型捕获下一轮收到的工具结果，覆盖提交及先解释各两条 9000 汉字备注（提交使用已选项），含超过 2000 个输入换行，确认原始结果超过 50 KiB、JSON 可解析、末尾备注逐字一致且澄清范围准确，不以格式化函数单测替代。

## 3. 卡片与操作

- [x] 3.1 在 plugins/ask/ask-state.ts、questions-form.tsx、web.tsx 和 messages.ts 接入中英文标签、两层备注、末尾复核、模式投影与放弃确认；状态测试覆盖跨题草稿、复核修改、防误退出与提交失败不丢输入，并检查新增文案双语键、动态参数、英语回退与切换语言保留备注，更新 README 操作说明。
- [x] 3.2 接入 path-completion.tsx 和公开 Files 搜索，在 README 说明仅插入路径；测试回答及两种备注的光标替换、跨请求结果隔离和不可用时手填，核对无附件。
- [x] 3.3 完成 questions-form.tsx 键盘处理及 questions.module.css 触控布局，记录默认键位；调整 plugins/ask/test/browser/world.mjs、run.mjs 及 test:browser 脚本，移除默认启动对 PI_VIM、用户配置和 pi-vim 安装的依赖，仅在临时隔离实例显式启用 xzzpig.ask；记录浏览器依赖及运行方法。执行 pnpm --filter @xzzpig/pi-roam-ask run test:browser，先断言新版已启用且 pi-vim 未加载，再验证导航、选择、备注、输入法不误触和触控点击备注不切换选择，全部通过且进程正常退出才算完成，不能用 pnpm verify 替代。

## 4. 联调与集成

- [x] 4.1 运行插件类型检查、测试和 pnpm dev:check；用 pnpm dev 的独立实例从会话及收件箱验证等待、复核、空提交、解释与取消，核对 Agent 实收结果及当前工作区候选。
- [x] 4.2 在明暗主题与手机窄屏验证软键盘可见时编辑和补全可用，纯触控分别走通两种发送；记录脱敏验证结果。
- [x] 4.3 对照上游逐项复查修改并更新 subtrees/ask.json 同步与差异说明，运行 pnpm audit:fork-divergence、pnpm verify 和 git diff --check，报告失败或未验证项。

## 5. 原生 Agent 工具设置

第 1–4 组已在前次实施中完成并通过独立验收，本次仅执行第 5 组。保留现有暂存和未暂存改动，不重新导入。下列插件路径相对 plugins/ask/。

- [x] 5.1 核对现有工作树和派生审计基线。在 tool-settings.ts、server.ts 声明并服务 Ask 开关，保留请求类型。新增 test/tool-settings.test.ts，验证插件默认关闭、启用后种子两项全开、独立写入与持久化、用户编辑权限及项目和会话按最近覆盖、移除恢复和同级隔离。上级禁用 manage，覆盖只改 ask 时保留 manage；上级再改 manage，本级不变，删除覆盖才随上级。
- [x] 5.2 在 worker.ts 以生效条目替代固定注册，接入管理工具。扩展 test/agent.test.ts，在真实 harness 同一会话切换设置，逐轮捕获实际工具名和当前系统提示段（排除历史消息），用代码模式的原生提问工具清单作前后对照，验证 `questions__ask` 及专属提示同步消失和恢复、原生提问不变；验证无条目时无提问且沿用原生创建权限；已获工具后关闭 ask、撤销 Use 或增加更近禁用覆盖，旧调用均不新增问卷。提问关闭但允许管理时目标 Admin 可重开，目标权限不足则拒绝；调用会话禁用 manage 后，即使目标有权限，旧管理调用也不能写入，授权用户仍能调整。等待答复期间关闭，先确认设置已保存且 harness 已撤下工具，再结束问卷，观察至宿主恢复成功或报错，无补发或重复答复，不要求特定错误码。
- [x] 5.3 在 web.tsx、messages.ts 接入原生设置和覆盖表单，更新 README.md。扩展 test/browser/run.mjs，必要时调整 test/browser/world.mjs；在隔离 Roam 验证中英文入口、两个开关和关闭提示，演练全局、项目、会话覆盖与恢复，对照会话实际可用性；在同一浏览器流程中断言上级关闭 manage 后，本级覆盖表单预填的管理开关为关闭，仅修改 ask 并保存后管理开关仍关闭。保留原卡片回归。
- [x] 5.4 运行 `pnpm --filter @xzzpig/pi-roam-ask run typecheck`、该包的 test 和 test:browser、`pnpm dev:check`，用 `pnpm dev --isolated` 验证实际启用和切换。对照上游逐项复核并更新 subtrees/ask.json；运行 `pnpm audit:fork-divergence`、`pnpm verify`、`openspec validate add-roam-ask --strict` 和 `git diff --check`，报告失败、跳过及未验证项。
