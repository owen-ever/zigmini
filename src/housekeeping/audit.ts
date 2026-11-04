import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ActResult, Trigger, Verdict } from "./types.ts";

export type AuditActor = "auto" | "operator" | "reconcile";

/** One line of `<home>/logs/housekeeping.jsonl`. `trigger` is null for an operator or reconcile clean; `verdict` "error" means find/judge threw. */
export interface AuditLine {
	at: string;
	trigger: Trigger | null;
	actor: AuditActor;
	collector: string;
	id: string | null;
	target: string | null;
	verdict: Verdict["kind"] | "error";
	evidence: Record<string, unknown> | null;
	method: ActResult["method"] | null;
	ok: boolean;
	error?: string;
}

export interface AuditSink {
	append(line: AuditLine): void;
}

export const AUDIT_TAIL_DEFAULT = 100;
export const AUDIT_TAIL_MAX = 1000;

export function auditPath(home: string): string {
	return join(home, "logs", "housekeeping.jsonl");
}

export function createAudit(file: string): AuditSink & { tail(limit?: number): AuditLine[] } {
	return {
		append(line) {
			mkdirSync(dirname(file), { recursive: true });
			appendFileSync(file, `${JSON.stringify(line)}\n`);
		},
		tail(limit = AUDIT_TAIL_DEFAULT) {
			const count = Math.min(Math.max(Math.floor(limit), 0), AUDIT_TAIL_MAX);
			if (count === 0) return [];
			let text: string;
			try {
				text = readFileSync(file, "utf8");
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
				throw error;
			}
			const lines: AuditLine[] = [];
			for (const raw of text.split("\n")) {
				if (raw.trim() === "") continue;
				try {
					lines.push(JSON.parse(raw) as AuditLine);
				} catch {
					continue;
				}
			}
			return lines.slice(-count);
		},
	};
}
