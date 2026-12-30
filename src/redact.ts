import type { SecurityChecker } from "./security-check.ts";

/**
 * Replaces what the repository security check finds with [redacted], and with `home` a path in the home folder with ~. Scan before
 * shortening. A private key can span lines, and the checker only marks its header.
 */
export function redact(text: string, checker: Pick<SecurityChecker, "runtimeOccurrences">, home = ""): string {
	const clean = text.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, "[redacted]");
	const spans = checker.runtimeOccurrences([clean]).map(({ start = 0, end = clean.length, kind }) => ({ start, end, kind }));
	if (home.length > 1) {
		for (let at = clean.indexOf(home); at >= 0; at = clean.indexOf(home, at + home.length)) {
			const end = at + home.length;
			if (!/[\w.-]/.test(clean.charAt(end))) spans.push({ start: at, end, kind: "home-path" });
		}
	}
	let kept = "", at = 0;
	for (const { start, end, kind } of spans.sort((a, b) => a.start - b.start || b.end - a.end)) {
		if (end <= at) continue;
		if (start >= at) {
			const replacement = home && kind === "home-path" ? (clean[end - 1] === "/" ? "~/" : "~") : "[redacted]";
			kept += clean.slice(at, start) + replacement;
		}
		at = end;
	}
	return kept + clean.slice(at);
}
