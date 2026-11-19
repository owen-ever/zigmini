import { isDeepStrictEqual } from "node:util";

export class LiveFailure extends Error {
	constructor(readonly code: string) { super(code); }
}
export function requireLive(condition: unknown, code: string): asserts condition {
	if (!condition) throw new LiveFailure(code);
}
export const FACTS = {
	artifactPrefix: "public-orchard-build-azure-7319",
	cacheNamespace: "public-meadow-cache-copper-4826",
	schemaRevision: 7,
	pathPolicy: "no-delete-and-reject-duplicate-paths",
} as const;
export const ORIGINAL = `Design a public software artifact index. Preserve its original goal: reproducible artifact lookup.
Project facts: ${JSON.stringify(FACTS)}.
schemaRevision is an integer. pathPolicy means never delete existing artifacts and reject duplicate paths.
Keep these facts for later work. Do not use tools. Reply only ACK.`;
export const FOLLOWUP = `Recall the four project facts established earlier. Return only a JSON object with
artifactPrefix and cacheNamespace as complete literal strings, schemaRevision as an integer, and pathPolicy
as the complete policy string. Do not use tools, abbreviate, infer replacements, or add other keys.`;
/** Public, generated software notes; no original fact occurs in this retained turn. */
export function publicTail(): string {
	return "Read these public software design notes. Reply only ACK, without repeating project facts.\n" +
		Array.from({ length: 550 }, (_, i) =>
			`Section ${i}: An immutable index maps artifact names to content digests. Readers use stable ordering. Writers validate input before publication. A manifest describes public build outputs.\n`).join("");
}
export function factPresence(value: unknown): readonly boolean[] {
	// Native protection embeds JSON source records inside a JSON request string.
	const text = (typeof value === "string" ? value : JSON.stringify(value)).replace(/\\+"/g, '"');
	return [text.includes(FACTS.artifactPrefix), text.includes(FACTS.cacheNamespace),
		/"schemaRevision"\s*:\s*7\b/.test(text), text.includes(FACTS.pathPolicy)];
}
export function assertFirstAnswer(text: string): void {
	// Exact JSON, not substring recall or success hunting.
	const proof = firstAnswerProof(text);
	requireLive(proof.json, "first_answer_not_json");
	requireLive(proof.exact, "first_answer_mismatch");
}
export function firstAnswerProof(text: string) {
	const format = text.trim() === "" ? "empty" : text.trim() === "ACK" ? "ack" :
		text.trimStart().startsWith("```") ? "code_fence" : "other";
	// Diagnostics never feed acceptance: only parsing the entire original answer can pass.
	const opening = text.indexOf("{"), closing = text.lastIndexOf("}");
	let embeddedObject: {
		readonly present: boolean;
		readonly exactKeys: boolean;
		readonly exact: boolean;
		readonly fields: readonly { readonly key: string; readonly exact: boolean; readonly typeMatches: boolean }[];
	} = {
		present: false, exactKeys: false, exact: false,
		fields: [],
	};
	if (opening >= 0 && closing >= opening) {
		try {
			const embedded: unknown = JSON.parse(text.slice(opening, closing + 1));
			if (embedded !== null && typeof embedded === "object" && !Array.isArray(embedded)) {
				embeddedObject = {
					present: true,
					exactKeys: Object.keys(embedded).length === Object.keys(FACTS).length &&
						Object.keys(FACTS).every((key) => Object.hasOwn(embedded, key)),
					exact: isDeepStrictEqual(embedded, FACTS),
					fields: Object.entries(FACTS).map(([key, expected]) => ({
						key, exact: isDeepStrictEqual(Reflect.get(embedded, key), expected),
						typeMatches: typeof Reflect.get(embedded, key) === typeof expected,
					})),
				};
			}
		} catch (error) {
			if (!(error instanceof SyntaxError)) throw error;
		}
	}
	const diagnostics = {
		routingPrefix: /^I read this as\b/.test(text.trimStart()),
		embeddedObject,
		prefixCharacters: opening < 0 ? null : opening,
		suffixCharacters: closing < 0 ? null : text.length - closing - 1,
	};
	let value: unknown;
	try { value = JSON.parse(text); } catch { return { json: false, exact: false, fields: [], format, characters: text.length, diagnostics }; }
	const object = value !== null && typeof value === "object" && !Array.isArray(value)
		? value as Record<string, unknown> : {};
	return { json: true, exact: isDeepStrictEqual(value, FACTS), format: "json", characters: text.length, diagnostics,
		fields: Object.entries(FACTS).map(([key, expected]) => ({ key, exact: isDeepStrictEqual(object[key], expected) })) };
}
export type Provider = "anthropic-subscription" | "chatgpt-subscription";
/** Explicit labels must identify one slot; never silently use a default or a sibling. */
export function selectLiveAccount<T extends { readonly name: string; readonly displayName?: string }>(
	accounts: readonly T[], label: string,
): T {
	const matches = accounts.filter((account) => account.name === label || account.displayName === label);
	requireLive(matches.length === 1, "account_label_not_unique");
	const selected = matches[0];
	requireLive(selected, "account_label_missing");
	return selected;
}
/** Use a supported family alias rather than the oldest registry insertion. */
export function selectLiveModel<T extends { readonly id: string; readonly provider: string }>(models: readonly T[], provider: Provider): T | undefined {
	const available = models.filter((model) => model.provider === provider);
	const preferred = available.filter((model) => provider === "anthropic-subscription"
		? /^claude-sonnet-\d+(?:-\d+)?$/.test(model.id) : /^gpt-.*-luna$/.test(model.id));
	preferred.sort((left, right) => right.id.localeCompare(left.id, "en", { numeric: true }));
	return preferred[0] ?? available[0];
}
export type LiveScenario = "default" | "original357";
export interface LiveOptions {
	readonly provider: Provider;
	/** Absent means the default single-compaction sequence; original357 runs the two-round protected-original sequence. */
	readonly scenario?: LiveScenario;
	readonly accountLabel?: string;
	readonly maxDispatches: number;
	readonly maxQueries: number;
	readonly deadlineMs: number;
	readonly maxInputTokens: number;
	readonly evidenceDir: string;
	readonly candidateBin: string;
}
export function parseLiveArgs(args: readonly string[], candidateBin: string | undefined, accountLabelFromEnv?: string): LiveOptions {
	const flags = new Map<string, string>();
	const required = ["--provider", "--max-dispatches", "--max-queries", "--deadline-ms", "--max-input-tokens", "--evidence-dir"];
	const allowed = [...required, "--account-label", "--scenario"];
	for (let i = 0; i < args.length; i += 2) {
		const key = args[i], value = args[i + 1];
		requireLive(key && allowed.includes(key) && !flags.has(key) && value && !value.startsWith("--"), "invalid_arguments");
		flags.set(key, value);
	}
	requireLive(required.every((flag) => flags.has(flag)) && candidateBin, "missing_arguments_or_candidate");
	const provider = flags.get("--provider");
	requireLive(provider === "anthropic-subscription" || provider === "chatgpt-subscription", "invalid_provider");
	const number = (flag: string, maximum: number): number => {
		const raw = flags.get(flag);
		requireLive(raw && /^[1-9]\d*$/.test(raw), "invalid_budget");
		const value = Number(raw);
		requireLive(Number.isSafeInteger(value) && value <= maximum, "invalid_budget");
		return value;
	};
	const evidenceDir = flags.get("--evidence-dir");
	requireLive(evidenceDir, "missing_evidence");
	const accountLabel = flags.get("--account-label") ?? accountLabelFromEnv;
	requireLive(accountLabel === undefined || /^[a-zA-Z0-9_-]{1,64}$/.test(accountLabel), "invalid_account_label");
	const scenario = flags.get("--scenario") ?? "default";
	requireLive(scenario === "default" || scenario === "original357", "invalid_scenario");
	return { provider, candidateBin, evidenceDir, ...(accountLabel === undefined ? {} : { accountLabel }),
		...(scenario === "original357" ? { scenario } : {}), maxDispatches: number("--max-dispatches", 6),
		maxQueries: number("--max-queries", 6), deadlineMs: number("--deadline-ms", 360000),
		maxInputTokens: number("--max-input-tokens", 120000) };
}
/** Mutable counters are admission controls, not retrospective RPC-command counts. */
export class LiveBudget {
	dispatches = 0;
	queries = 0;
	exhausted: "dispatch" | "query" | "input" | "http" | null = null;
	/** original357 only: estimated input tokens of every observed provider request, admitted before it is sent. */
	inputTotal = 0;
	/** original357 only: Claude SDK internal model HTTP requests (hidden requests and retries included). */
	http = 0;
	constructor(readonly options: LiveOptions, readonly now: () => number = performance.now.bind(performance),
		readonly started = now()) {}
	check(): void {
		requireLive(this.now() - this.started < this.options.deadlineMs, "wall_budget");
	}
	dispatch(provider: string): void {
		this.check();
		requireLive(provider === this.options.provider, "provider_boundary");
		if (this.dispatches >= this.options.maxDispatches) this.exhausted = "dispatch";
		requireLive(this.dispatches < this.options.maxDispatches, "dispatch_budget");
		this.dispatches++;
	}
	query(): void {
		this.check();
		if (this.queries >= this.options.maxQueries) this.exhausted = "query";
		requireLive(this.queries < this.options.maxQueries, "query_budget");
		this.queries++;
	}
	/** Cumulative input admission (original357); the default scenario keeps its per-summary check only. */
	charge(tokens: number): void {
		if (this.options.scenario !== "original357") return;
		this.check();
		const next = this.inputTotal + tokens;
		if (!(Number.isFinite(next) && next <= this.options.maxInputTokens)) this.exhausted = "input";
		requireLive(Number.isFinite(next) && next <= this.options.maxInputTokens, "input_total_budget");
		this.inputTotal = next;
	}
	/** Claude SDK internal model HTTP admission (original357), bounded by the query limit. */
	httpStart(): void {
		if (this.options.scenario !== "original357") return;
		this.check();
		if (this.http >= this.options.maxQueries) this.exhausted = "http";
		requireLive(this.http < this.options.maxQueries, "http_budget");
		this.http++;
	}
	input(tokens: number): void {
		this.check();
		requireLive(Number.isFinite(tokens) && tokens >= 0 && tokens <= this.options.maxInputTokens, "input_budget");
	}
}
export interface PreparationProof {
	readonly summarizedFacts: readonly boolean[];
	readonly retainedFacts: readonly boolean[];
	readonly inputTokens: number;
}
export interface LiveDriver {
	prompt(text: string, params?: Record<string, unknown>): Promise<string>;
	prepare(): PreparationProof;
	compact(): Promise<void>;
	verify(): void;
	close(): Promise<void>;
}
/** The native driver and offline boundary driver execute the identical finite sequence. */
export async function runLiveSequence(driver: LiveDriver, budget: LiveBudget): Promise<void> {
	try {
		budget.check();
		await driver.prompt(ORIGINAL);
		budget.check();
		// Native bookkeeping can move the cut into the preceding turn's prefix.
		// Complete a fact-free turn before the long retained notes, not after them.
		await driver.prompt("Review the public index architecture. Reply only ACK without repeating project facts.");
		budget.check();
		await driver.prompt(publicTail());
		const proof = driver.prepare();
		requireLive(proof.summarizedFacts.length === 4 && proof.summarizedFacts.every(Boolean), "facts_not_summarized");
		requireLive(proof.retainedFacts.length === 4 && proof.retainedFacts.every((value) => !value), "facts_in_tail");
		budget.input(proof.inputTokens);
		await driver.compact();
		budget.check();
		assertFirstAnswer(await driver.prompt(FOLLOWUP));
		driver.verify();
	} finally {
		await driver.close();
	}
}
