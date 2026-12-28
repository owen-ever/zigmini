// Shared pure matching engine for tracked files, Git objects and release artifacts.
export type Severity = "secret" | "personal";
export interface Rule {
	readonly id: string;
	readonly severity: Severity;
	readonly pattern: string;
	readonly flags?: string;
	readonly group?: number;
	readonly minEntropy?: number;
}
export interface CompiledRule extends Rule { readonly regex: RegExp }
export interface AllowEntry {
	readonly value?: string;
	readonly cidr?: string;
	readonly domain?: string;
	/** Exact source paths, or directory prefixes ending in /; omitted for public/reserved values. */
	readonly files?: readonly string[];
	readonly rule?: string;
	readonly reason: string;
}
export interface Hit { readonly rule: string; readonly severity: Severity; readonly value: string }

export function entropy(value: string): number {
	const counts = new Map<string, number>();
	for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
	let bits = 0;
	for (const n of counts.values()) {
		const p = n / value.length;
		bits -= p * Math.log2(p);
	}
	return bits;
}

export function compileRules(rules: readonly Rule[]): CompiledRule[] {
	return rules.map((rule) => {
		if (!rule.id || (rule.severity !== "secret" && rule.severity !== "personal")) throw new Error(`secret_scan_rule_invalid:${rule.id}`);
		try {
			return { ...rule, regex: new RegExp(rule.pattern, `${rule.flags ?? ""}g`) };
		} catch {
			throw new Error(`secret_scan_rule_invalid:${rule.id}`);
		}
	});
}

export function validateAllow(entries: readonly AllowEntry[]): AllowEntry[] {
	return entries.map((entry, index) => {
		const kinds = [entry.value, entry.cidr, entry.domain].filter((kind) => kind !== undefined).length;
		if (kinds !== 1 || typeof entry.reason !== "string" || entry.reason.trim() === "") throw new Error(`secret_scan_allow_invalid:${index}`);
		return entry;
	});
}

export function ipv4ToInt(ip: string): number | null {
	const parts = ip.split(".");
	if (parts.length !== 4) return null;
	let value = 0;
	for (const part of parts) {
		if (!/^\d{1,3}$/.test(part) || Number(part) > 255) return null;
		value = value * 256 + Number(part);
	}
	return value;
}

export function inCidr(ip: string, cidr: string): boolean {
	const [base, bits] = cidr.split("/");
	const address = ipv4ToInt(ip);
	const network = ipv4ToInt(base ?? "");
	const prefix = Number(bits);
	if (address === null || network === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
	const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
	return ((address & mask) >>> 0) === ((network & mask) >>> 0);
}

export function isAllowed(rule: string, value: string, allow: readonly AllowEntry[], file?: string): boolean {
	for (const entry of allow) {
		if (entry.rule !== undefined && entry.rule !== rule) continue;
		if (entry.files !== undefined && (file === undefined || !entry.files.some((path) => path.endsWith("/") ? file.startsWith(path) : file === path))) continue;
		if (entry.value !== undefined && (entry.value === value || (rule === "email" && entry.value.toLowerCase() === value.toLowerCase()))) return true;
		if (entry.cidr !== undefined && rule === "ipv4" && inCidr(value, entry.cidr)) return true;
		if (entry.domain !== undefined && rule === "email") {
			const host = value.slice(value.lastIndexOf("@") + 1).toLowerCase();
			const domain = entry.domain.toLowerCase();
			if (host === domain || host.endsWith(`.${domain}`)) return true;
		}
	}
	return false;
}

/** `inCode` tells whether a range of the line is code of its file (codeReader): a server name there is a property or a module (bug 832). */
export function scanLine(text: string, rules: readonly CompiledRule[], allow: readonly AllowEntry[], file?: string,
	inCode?: (start: number, end: number) => boolean): Hit[] {
	const hits: Hit[] = [];
	for (const rule of rules) {
		for (const match of text.matchAll(rule.regex)) {
			const value = match[rule.group ?? 0];
			if (!value) continue;
			if (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) continue;
			if (isAllowed(rule.id, value, allow, file)) continue;
			if (rule.id === "internal-host" && inCode?.(match.index, match.index + value.length)) continue;
			hits.push({ rule: rule.id, severity: rule.severity, value });
		}
	}
	return hits;
}
