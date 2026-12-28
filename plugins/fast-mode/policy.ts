export const protocols = [
  "openai-completions",
  "openai-responses",
  "openai-codex-responses",
];
export const maxPatterns = 32;
export const maxLength = 256;
export function compile(patterns: readonly string[]) {
  if (patterns.length > maxPatterns) return;
  const rules: RegExp[] = [];
  for (const pattern of patterns) {
    if (!pattern.trim() || pattern.length > maxLength) return;
    try {
      rules.push(new RegExp(pattern));
    } catch {
      return;
    }
  }
  return rules;
}
export function eligible(patterns: readonly string[], id: string, api: string) {
  return (
    protocols.includes(api) &&
    compile(patterns)?.some((rule) => rule.test(id)) === true
  );
}

// 目录摘要没有协议字段；预览只按原始 ID 匹配，实际请求另行校验协议。
export function matchingModels(
  patterns: readonly string[],
  models: readonly { readonly model: string }[],
) {
  const rules = compile(patterns);
  if (!rules?.length) return [];
  const matches = new Set<string>();
  for (const { model } of models)
    if (rules.some((rule) => rule.test(model))) matches.add(model);
  return [...matches];
}
