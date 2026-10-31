import { randomUUID } from "node:crypto";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { SCHEMA_VERSION, writeBaselineAtomic, type BaselineFile } from "./security/baseline.ts";
import { machineTerms, normalizeTerm } from "./security/terms.ts";
import type { Store } from "./store.ts";

interface AutomaticValues {
	readonly home: string;
	readonly user: string;
}

interface BaselineExportOptions {
	readonly secrets: string;
	readonly gatewayVersion: string;
}

interface BaselineExportDeps {
	readonly home?: string;
	readonly user?: string;
	readonly now?: () => Date;
	readonly log?: (code: "write_failed") => void;
}

/** Account names and home paths remain protected even when an old allow row grants repo access. */
export function isAutomaticBaselineValue(value: string, automatic: AutomaticValues): boolean {
	const normalized = normalizeTerm(value.trim());
	return normalized === normalizeTerm(automatic.home) || normalized === normalizeTerm(automatic.user);
}

/** Automatic values are computed for the file, never persisted as DB terms. */
export function projectBaseline(input: Omit<BaselineFile, "schemaVersion">): BaselineFile {
	const automatic = machineTerms(input);
	return {
		...input, schemaVersion: SCHEMA_VERSION, revision: input.revision,
		home: automatic.home,
		terms: [...new Set([...input.terms, ...automatic.terms])],
		allow: input.allow.map((entry) => ({
			value: entry.value,
			scopes: isAutomaticBaselineValue(entry.value, input)
				? entry.scopes.filter((scope) => scope !== "repo") : entry.scopes,
		})),
	};
}

/** The gateway's post-commit export boundary. File failure never rolls back a successful DB write. */
export class SecurityBaseline {
	readonly baselineId: string;
	exportedAt: string | null = null;
	private exportError: "write_failed" | null = null;

	constructor(private readonly store: Store, private readonly options: BaselineExportOptions,
		private readonly deps: BaselineExportDeps = {}) {
		const existing = store.getSetting("security.baselineId");
		this.baselineId = existing ?? randomUUID();
		if (existing === null) store.setSetting("security.baselineId", this.baselineId);
		this.export();
	}

	auto(): AutomaticValues {
		return { home: this.deps.home ?? homedir(), user: this.deps.user ?? userInfo().username };
	}

	isAutomaticValue(value: string): boolean {
		return isAutomaticBaselineValue(value, this.auto());
	}

	status() {
		return { baselineRevision: this.store.securityAllowedValues().revision,
			baselineId: this.baselineId, exportError: this.exportError };
	}

	/** Called at startup and synchronously after each committed baseline or allow-list change. */
	export(): void {
		const { revision, values } = this.store.securityAllowedValues();
		const file = projectBaseline({
			baselineId: this.baselineId, revision,
			terms: this.store.securityBaselineTerms().terms.map((term) => term.value),
			...this.auto(),
			allow: values.map((entry) => ({ value: entry.value, scopes: entry.scopes ?? ["transport"] })),
			exportedAt: (this.deps.now?.() ?? new Date()).toISOString(),
			gatewayVersion: this.options.gatewayVersion,
		});
		// The writer always belongs to this gateway home, not a scanner's input-file override.
		const result = writeBaselineAtomic(join(this.options.secrets, "security-baseline.json"), file);
		if (!result.ok) {
			this.exportError = result.error;
			if (this.deps.log) this.deps.log(result.error);
			else console.error("security baseline export failed", result.error);
			return;
		}
		this.exportError = null;
		this.exportedAt = file.exportedAt;
	}

	addTerm(value: string, expectedRevision?: number) {
		const result = this.store.addSecurityBaselineTerm(value, expectedRevision);
		this.export();
		return result;
	}

	removeTerm(id: string, expectedRevision?: number) {
		const result = this.store.removeSecurityBaselineTerm(id, expectedRevision);
		if (result.removed > 0) this.export();
		return result;
	}

	setAllowScopes(id: string, scopes: readonly string[], expectedRevision?: number) {
		const result = this.store.setSecurityAllowScopes(id, scopes, expectedRevision);
		this.export();
		return result;
	}
}
