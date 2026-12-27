---
name: roam-publish
description: 准备或核查 oh-my-roam 插件的独立版本、versions.json、更新记录、npm 源码包、GitHub Actions OIDC 发布及缺失标签恢复时使用。
---

# 发布 Roam 插件

从仓库根目录操作。先读[版本规则](../../../docs/versioning.md)和[发布手册](../../../docs/automatic-publishing.md)。没有明确要求时，只做发布准备和不上传的验证。提交、推送（推 main 可能发布所有候选）、账号配置、首次上传、打标签、触发正式工作流和 OpenSpec 归档均须另获授权。不要读取或保存登录凭据。

1. 按[开发指南](../../../docs/development.md)进入环境，检查工作树、暂存区和 `versions.json` 全部条目。对照每包 npm 最近已发版本、Git 标签、待发布改动及依赖，说明兼容性、数据迁移与建议版本。上游派生包按[差异技能](../roam-fork-divergence/SKILL.md)复核来源、许可与补丁。
2. 只更新目标插件的双清单、更新记录、说明和根版本表对应项。检查入口、样式、翻译、宿主 peer/dev、运行依赖和 npm 文件范围；不要生成静态模型或打包开发实例。许可或包归属不清时先询问。
3. 按手册执行冻结安装、`pnpm verify`、`pnpm release:plan`、`pnpm release:pack`。逐包核对实际归档、SHA-512 和解包后的官方检查，在隔离实例或宿主测试环境加载并验证关键功能。临时证据仅放 `artifacts/release/`，不记录登录链接、密钥或用户数据。
4. 用 `pnpm release:gate` 确认正式发布资格。活动变更阻止正式发布，不自动归档或跳过；缺失上游对象、依赖、规格校验失败或无法核对 npm 时停止发布。报告检查结果、全部候选、阻塞及尚需人工授权项。
5. 只有获准后才按手册走 main 工作流。核对远端版本、完整性、标签、provenance 和隔离安装结果，区分本地演练、已上传及已打标签。部分失败先复核再重跑，绝不覆盖现有版本或强推标签。
