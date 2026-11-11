/** Apply existing-file unified diffs exactly. No shell, fuzzy matching, or filesystem writes. */
export function patchPath(value: string): string {
	if (value.includes("\\") || value.split("/").some((part) => !part || part === "." || part === "..")) {
		throw new Error(`patch_path_invalid:${value}`);
	}
	return value;
}

/**
 * A file section whose blocks start with this line replaces text instead of lines: `-<old>` then `+<new>`, where <old>
 * occurs exactly once in the file. For one-line minified files, so a patch never repeats the whole line.
 */
export const REPLACE_BLOCK = "@@ replace @@";

export function applyPatch(patch: string, read: (path: string) => string): Map<string, string> {
	const lines = patch.split("\n");
	if (lines.pop() !== "") throw new Error("patch_missing_final_newline");
	const result = new Map<string, string>();
	let i = 0;
	while (i < lines.length) {
		const header = lines[i++]!;
		if (header.startsWith("diff ") || header.startsWith("index ") || header === "") continue;
		if (!header.startsWith("--- a/")) throw new Error("patch_old_header_invalid");
		const path = patchPath(header.slice(6).split("\t")[0]!);
		const next = lines[i++] ?? "";
		if (!next.startsWith("+++ b/") || next.slice(6).split("\t")[0] !== path) throw new Error("patch_new_header_invalid");
		if (lines[i] === REPLACE_BLOCK) {
			let text = result.get(path) ?? read(path);
			while (lines[i] === REPLACE_BLOCK) {
				i++;
				const from = lines[i++] ?? "";
				const to = lines[i++] ?? "";
				if (!from.startsWith("-") || from.length < 2 || !to.startsWith("+")) throw new Error(`patch_replace_invalid:${path}`);
				const old = from.slice(1);
				const at = text.indexOf(old);
				if (at < 0 || text.includes(old, at + 1)) throw new Error(`patch_replace_match:${path}`);
				text = text.slice(0, at) + to.slice(1) + text.slice(at + old.length);
			}
			result.set(path, text);
			continue;
		}
		const source = (result.get(path) ?? read(path)).match(/[^\n]*\n|[^\n]+$/g) ?? [];
		const output: string[] = [];
		let cursor = 0;
		let hunks = 0;
		while (lines[i]?.startsWith("@@ ")) {
			const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?:.*)$/.exec(lines[i++]!);
			if (!hunk) throw new Error(`patch_hunk_invalid:${path}`);
			const oldAt = Math.max(0, Number(hunk[1]) - 1);
			const newAt = Math.max(0, Number(hunk[3]) - 1);
			const oldCount = Number(hunk[2] ?? 1);
			const newCount = Number(hunk[4] ?? 1);
			if (oldAt < cursor || oldAt > source.length) throw new Error(`patch_hunk_position:${path}`);
			output.push(...source.slice(cursor, oldAt));
			cursor = oldAt;
			if (output.length !== newAt) throw new Error(`patch_hunk_offset:${path}`);
			let removed = 0;
			let added = 0;
			while (removed < oldCount || added < newCount) {
				const line = lines[i++] ?? "";
				const kind = line[0];
				if (kind !== " " && kind !== "-" && kind !== "+") throw new Error(`patch_hunk_line:${path}`);
				let text = `${line.slice(1)}\n`;
				if (lines[i] === "\\ No newline at end of file") {
					text = text.slice(0, -1);
					i++;
				}
				if (kind !== "+") {
					if (source[cursor++] !== text) throw new Error(`patch_context_mismatch:${path}`);
					removed++;
				}
				if (kind !== "-") {
					output.push(text);
					added++;
				}
			}
			if (removed !== oldCount || added !== newCount) throw new Error(`patch_hunk_count:${path}`);
			hunks++;
		}
		if (hunks === 0) throw new Error(`patch_hunks_missing:${path}`);
		output.push(...source.slice(cursor));
		result.set(path, output.join(""));
	}
	if (result.size === 0) throw new Error("patch_empty");
	return result;
}
