# 导入和维护上游

使用 Git subtree 的 squash 模式。以下命令从仓库根目录在同一个 Bash 会话中执行，替换示例值。`add` 和 `merge` 会创建本地提交，必须先取得授权；本仓库需已有初始提交，`git status --porcelain` 应为空。先确认许可证和署名要求，检查上游子目录是否依赖目录外的代码、资源或工具。

## 选择来源

首次导入先确定名称、来源和分支。目标目录必须不存在，不能覆盖同名记录或 remote。

```bash
name=example
prefix="plugins/$name"       # 共享库改为 packages/$name
remote="upstream-$name"
source=https://github.com/OWNER/REPO.git
ref=main
upstream_path=''             # 子目录示例：plugins/example
git remote add "$remote" "$source"
```

已有 fork 更新时，不重复添加 remote。从记录恢复变量，先核对工作树和当前基线。新 clone 需要执行 `direnv allow` 加载 remote，缺少原始提交时按下一节获取。

```bash
name=example
record="subtrees/$name.json"
prefix=$(jq -r .prefix "$record")
remote=$(jq -r .remote "$record")
source=$(jq -r .source "$record")
ref=$(jq -r .ref "$record")
upstream_path=$(jq -r '.upstreamPath // empty' "$record")
old=$(jq -r .upstreamCommit "$record")
git remote get-url "$remote"  # 确认与 source 一致
```

## 获取并提取

只在明确执行同步或准备基线时访问上游。squash 不保证新 clone 包含原始提交。仅准备审计时，可用 `git fetch "$remote" "$ref"`，再用 `git cat-file -e "$old^{commit}"` 确认原提交可读；若分支已改写，需另取包含该提交的历史，不要用最新 HEAD 替代基线。

```bash
git fetch "$remote" "$ref"
sha=$(git rev-parse 'FETCH_HEAD^{commit}')
target=$sha
if [ -n "$upstream_path" ]; then
  target=$(git subtree split --prefix="$upstream_path" "$sha")
fi
git ls-tree "$target"
```

任何一步失败都应停止。核对 `sha` 和导入内容。子目录导入时 `target` 是拆分出的提交，**记录的 upstreamCommit 始终是 sha**。更新时先执行 `pnpm audit:fork-divergence`，审阅 `git diff "$old" "$sha"`（可用 `-- "$upstream_path"` 限定子目录），核对维护清单。

## 导入或更新（二选一）

```bash
# 首次导入
git subtree add --prefix="$prefix" --squash "$target"
```

```bash
# 后续更新
git subtree merge --prefix="$prefix" --squash "$target"
```

冲突时用 `git status` 和 `git diff` 逐文件检查，结合 reapplyOnSync、doNotReintroduce 保留必要补丁；不要整体选 ours/theirs。确认后逐文件暂存，按 Git 提示完成合并；需要放弃且仍在合并中时使用 `git merge --abort`。无法判断的行为先询问。合并完成前不要推进元数据。

## 记录并验证

按[命名与身份规范](naming.md)修改本地 npm 包名。插件 fork 从原始提交读取 `plugin.json.name`，在记录中写入 `identity`，默认 independent，只有作为同 ID 替代品才选 replacement。库删除模板中的 identity。核对 ID 引用、双清单版本，并按插件实际行为复核默认启用状态；在同步清单中记录需要重新应用的身份调整。

1. 首次复制 [模板](../subtrees/template.json.example) 到 `subtrees/<name>.json`。按[字段说明](../subtrees/AGENTS.md)填写或更新来源、原始 SHA、时间（`date -u +%FT%TZ`）和维护清单。整仓删除 upstreamPath。许可证和署名随代码保留；将准确的导入路径加入根 `.prettierignore`，不要重新格式化上游文件。
2. `pnpm check:upstreams` 校验记录；`direnv reload` 重新加载。若导入引入依赖，审查后运行 `pnpm install`，核对根锁文件。
3. `pnpm audit:fork-divergence` 按工作树对照原始树，包含新增的非忽略文件、内容、可执行位、符号链接及删除。未声明差异会输出 path 和 state。先去除非必要差异，确认保留的逐项写入 knownDebt，如 `{"path":"obsolete.txt","state":"deleted","reason":"已由宿主提供"}`。文件状态为 `模式:Git blob SHA`，再次修改或旧声明失效都需重新审阅。不要批量自动接受。
4. 执行 `pnpm verify` 及实际插件所需的宿主检查。复核暂存内容，在授权范围内单独提交记录、适配和锁文件，勿将仓库管理文件放进导入目录。

## direnv 与 ref 迁移

环境导出 `OH_MY_ROAM_ROOT`、`ROAM_UPSTREAM_METADATA_DIR`、`ROAM_UPSTREAM_NAMES` 和 `ROAM_UPSTREAM_<NAME>_{SOURCE,REMOTE,REF,COMMIT,PREFIX,PATH}`；NAME 大写并把连字符替换为下划线，PATH 为上游相对路径。进入目录会先检查全部记录、已有 URL 和本地 `remote.<remote>.roam-ref`，再补齐缺失 remote 和锁。不 fetch、合并、提交或推送。

URL 冲突时先比对记录与 `git remote -v`，查清来源，禁止自动覆盖。需要变更 ref 时先确认新目标，显式 fetch 并审阅新旧历史，按上述流程同步。同步成功后一起更新记录及 `git config --local "remote.$remote.roam-ref" "$ref"`（ref 为新值），再校验和重载。其他 clone 遇到 ref 冲突也应先核对已提交的迁移，再更新本地锁。

## 全新检出的差异审计

CI（含发布准备）和本地 `pnpm publish:all` 在验证前调用 `node scripts/prepare-upstreams.mjs`。它遍历所有记录，只为缺少的原始提交从记录中的公开 GitHub HTTPS 仓库按完整 SHA 获取，并再次核实提交。不添加 remote、不合并、不切换分支，也不会用最新 HEAD 替代。上游不可用或提交无法核实时流程停止。

本地直接运行 `pnpm verify` 不会自动下载基线。新检出可先手动运行上述准备命令；非 GitHub 来源请按前文手动获取并核实。基线就绪后仍须通过 `pnpm audit:fork-divergence`。
