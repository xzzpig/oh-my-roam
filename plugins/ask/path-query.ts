export function fragment(value: string, end: number) {
	const match = /(?:^|\s)@([^\s@]{0,200})$/u.exec(value.slice(0, end));
	if (!match) return;
	const query = match[1]!;
	return { query, start: end - query.length - 1, end };
}
export function insertPath(value: string, range: { start: number; end: number }, path: string) {
	return {
		value: value.slice(0, range.start) + "@" + path + value.slice(range.end),
		caret: range.start + 1 + path.length,
	};
}
export function suggestions(search: () => Promise<string[]>, show: (paths: string[]) => void) {
	let active = true;
	void search().then(
		(paths) => {
			if (active) show(paths);
		},
		() => {
			if (active) show([]);
		},
	);
	return () => {
		active = false;
	};
}
