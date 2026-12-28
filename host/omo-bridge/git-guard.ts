import { mkdirSync, readFileSync, watch, type FSWatcher } from "node:fs";
import { join } from "node:path";
import { localRequest } from "../../src/local-request.ts";
import { gatewayUrl } from "../../src/runtime/gateway-url.ts";
import { runtimeHome, runtimePaths } from "../../src/runtime/paths.ts";
import {
	aboutCard, askedEntries, bypassReason, commitPlans, commitTarget, evalBypassReason, GIT_GUARD_ANSWER_RPC, guardCard, guardDirs, GUARD_ENV_MEMORY, GUARD_ENV_STATE,
	GuardState, inGuardDirs, inMemoryStore, proceedLabel, runGuardScan, scanCommand, settlesCard, withGuardAllow, withHeldCard, withoutGuardEnv, type GuardDenial, type GuardLanguage,
} from "../../src/security/git-guard.ts";
import { readUiLanguage } from "../../src/ui-language.ts";
import { parseWorkEnvelope } from "../../src/work-envelope.ts";

type Entry = { readonly id: string; readonly type: string; readonly customType?: string; readonly data?: unknown; readonly message?: { readonly role: string; readonly content: unknown } };
type Text = { readonly type: string; readonly text?: string };
type Context = {
	readonly cwd?: string;
	// Engine 5.1.188 reads entries asynchronously, 5.1.79 synchronously (work 0d5f1d7d): every read is awaited.
	readonly sessionManager: { getSessionFile(): string | undefined; getEntries(): Entry[] | Promise<Entry[]> };
	readonly ui: { select(title: string, options: string[], opts?: { toolCallId?: string }): Promise<string | undefined> };
};
type ToolCall = { readonly toolName: string; readonly toolCallId: string; readonly input: Record<string, unknown> };
type ToolResult = { readonly toolName: string; readonly toolCallId: string; readonly content: readonly Text[] };
interface ExtensionApi {
	readonly sessionKind: string;
	readonly sessionContext: Readonly<Record<string, string>>;
	on(event: "tool_call", handler: (event: ToolCall, ctx: Context) => unknown): void;
	on(event: "tool_result", handler: (event: ToolResult, ctx: Context) => unknown): void;
	on(event: "session_start" | "session_shutdown", handler: (event: unknown, ctx: Context) => unknown): void;
	readonly rpc: { emit(name: string, data: unknown): void; handle(name: string, handler: (data: unknown) => unknown): void };
	appendEntry(customType: string, data: unknown): void;
}

const NOTE = {
	en: { approved: "The user approved this one time. Run the same command again.", refused: "The user did not approve. Fix the files and try again.",
		allowed: "The user allowed the found values (kept in the allow list). Run the same command again.",
		later: "The user answers in the inbox card. Do not retry until the answer arrives.", user: "User answer" },
	ko: { approved: "사용자가 이번만 진행을 허가했습니다. 같은 명령을 다시 실행하세요.", refused: "사용자가 허가하지 않았습니다. 파일을 고친 뒤 다시 시도하세요.",
		allowed: "사용자가 걸린 값을 허용 목록에 넣고 진행을 허가했습니다. 같은 명령을 다시 실행하세요.",
		later: "사용자가 확인함 카드에서 답합니다. 답이 오기 전에는 다시 시도하지 마세요.", user: "사용자 답" },
} as const;

/** The latest work command this session received, in every shape the shared parser reads (work 013ff0d3); a work report must name it. */
export function latestCommand(entries: readonly Entry[], workId: string): { command_id: string; command_seq: number } | null {
	let found: { command_id: string; command_seq: number } | null = null;
	for (const entry of entries) {
		if (entry.type !== "message" || entry.message?.role !== "user") continue;
		const content = entry.message.content;
		const text = typeof content === "string" ? content : Array.isArray(content) ? content.map((part: Text) => part.text ?? "").join("\n") : "";
		const data = parseWorkEnvelope(text);
		if (data !== null && data.work_id === workId && typeof data.command_id === "string" && typeof data.command_seq === "number" &&
			(found === null || data.command_seq > found.command_seq)) found = { command_id: data.command_id, command_seq: data.command_seq };
	}
	return found;
}

/**
 * Git security guard of gateway main and work sessions (work 4e1eada5, src/security/git-guard.ts): refuses the ways around
 * the check, scans a plain commit before it runs, and turns a refusal (its own or the session hook's) into an inbox card.
 */
export default function gitGuard(pi: ExtensionApi): void {
	const role = pi.sessionContext.zgw_role, workId = pi.sessionContext.zgw_work, conv = pi.sessionContext.zgw_conv;
	const isMain = role === "main" && pi.sessionKind === "interactive" && Boolean(conv);
	const isWork = role === "work" && pi.sessionKind === "worker" && Boolean(workId);
	if (!isMain && !isWork) return;
	const home = runtimeHome();
	const dirs = guardDirs(home);
	const guarded = [dirs.hooks, dirs.state];
	const state = new GuardState(dirs.state);
	const packageRoot = join(import.meta.dir, "..", "..");
	const lang = (): GuardLanguage => readUiLanguage(home);
	const plainEnv = () => withoutGuardEnv(process.env) as NodeJS.ProcessEnv;
	const started = new Map<string, number>();

	const notifyMain = async (ctx: Context, denial: GuardDenial, summary: string) => {
		const sourceSessionPath = ctx.sessionManager.getSessionFile();
		const command = latestCommand(await ctx.sessionManager.getEntries(), workId as string);
		if (!sourceSessionPath || command === null) return;
		const reportId = JSON.stringify([sourceSessionPath, `git-guard:${denial.key}:${denial.at}`]);
		const data = { report_id: reportId, work_id: workId, command_id: command.command_id, kind: "progress", command_seq: command.command_seq, summary, details: summary };
		pi.appendEntry("zgw.work_report", data);
		const entry = (await ctx.sessionManager.getEntries()).find((e) => e.type === "custom" && e.customType === "zgw.work_report" &&
			typeof e.data === "object" && e.data !== null && (e.data as Record<string, unknown>).report_id === reportId);
		if (!entry) return;
		// Nobody waits for this notice, so a missing token file or gateway address must not leave an unhandled rejection either.
		try {
			const token = readFileSync(runtimePaths().omoTokenFile, "utf8").trim();
			await localRequest(new URL("/internal/work", gatewayUrl()), {
				method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
				body: JSON.stringify({ operation: "report", requestKey: reportId, sourceSessionPath, payload: { work_id: workId, entry_id: entry.id, report: entry.data } }),
				signal: AbortSignal.timeout(10_000),
			});
		} catch (error) {
			console.error(`git guard: main notice failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	};

	const logFailure = (what: string) => (error: unknown) => { console.error(`git guard: ${what} failed: ${error instanceof Error ? error.message : String(error)}`); };

	/**
	 * Improvement 822: main never pauses on a question, and its card has no time limit. The gateway keeps the card and ends this
	 * dialog at once, so the card outlives this session. The owner's answer comes back through GIT_GUARD_ANSWER_RPC, to the guard of
	 * the session main has then. A card about the same files takes the place of the older one.
	 */
	const handOver = (denial: GuardDenial, card: ReturnType<typeof guardCard>, language: GuardLanguage, ctx: Context, toolCallId: string | undefined): void => {
		const like = { conv: conv as string, repo: denial.repo ?? "", mode: denial.mode, engine: denial.sessionFile === null };
		const content = denial.content ?? { entries: [], tips: [] }, proceed = proceedLabel(language);
		const replaces = state.mainCards(like).filter((older) => aboutCard(older.card, content, plainEnv())).map(({ name }) => name);
		const name = state.keepMainCard({ ...like, toolCallId: toolCallId ?? null, title: card.title.split("\n")[0] ?? "", key: denial.key,
			approves: [proceed, ...(card.allow === null ? [] : [card.allow.option])], content: { ...content, entries: askedEntries(denial.outcome, content.entries) } });
		const held = { card: name, key: denial.key, mode: denial.mode, repository: denial.repoName, engine: like.engine, proceed, replaces };
		ctx.ui.select(withGuardAllow(withHeldCard(card.title, held), card.allow), [...card.options], toolCallId === undefined ? undefined : { toolCallId })
			.catch(logFailure("card"));
	};

	/**
	 * Show the card. A work waits for the answer, as with any required question; main is refused at once (handOver). A work's
	 * approval belongs to the denial's session file (bug 399). The gateway takes the engine's reply to its answer as the card's
	 * receipt (bug 426). A work's card stays recorded until it is answered; a later pass of the same session, repository and kind
	 * closes it (bug 419, see tool_result). "Allow and proceed" approves once like "proceed"; the gateway keeps the card's values in
	 * the allow list when the user picks it (the allow line of the card's title, withGuardAllow).
	 */
	const decide = async (denial: GuardDenial, ctx: Context, toolCallId: string | undefined): Promise<{ approved: boolean; note: string }> => {
		const language = lang(), card = guardCard(denial, language), note = NOTE[language];
		if (isMain) {
			handOver(denial, card, language, ctx, toolCallId);
			return { approved: false, note: `${card.text}\n${note.later}` };
		}
		if (denial.outcome.kind === "unable") void notifyMain(ctx, denial, card.title.split("\n").join(" / "));
		const open = toolCallId !== undefined && denial.sessionFile !== null && denial.repo !== undefined
			? state.recordCard({ sessionFile: denial.sessionFile, repo: denial.repo, mode: denial.mode, toolCallId, title: card.title.split("\n")[0] ?? "" }) : null;
		const answer = await ctx.ui.select(withGuardAllow(card.title, card.allow), [...card.options], toolCallId === undefined ? undefined : { toolCallId });
		if (answer !== undefined && open !== null) state.dropCard(open);
		const approval = answer === proceedLabel(language) ? note.approved : card.allow !== null && answer === card.allow.option ? note.allowed : null;
		if (approval === null) return { approved: false, note: `${card.text}\n${note.user}: ${answer ?? "-"}\n${note.refused}` };
		state.approve(denial.key, denial.sessionFile);
		return { approved: true, note: `${card.text}\n${note.user}: ${answer}\n${approval}` };
	};

	/**
	 * Improvement 822: main's cards that git of this call settled, whichever session raised them. A commit or push that has nothing to
	 * do with a card leaves it to the owner (settlesCard).
	 */
	const settledMainCards = (since: number, sessionFile: string): { toolCallId: string | null; title: string }[] =>
		state.claimPasses(since, sessionFile).flatMap(({ repo, mode, content }) => content === undefined ? []
			: state.mainCards({ conv: conv as string, repo, mode, engine: false }).filter(({ card }) => settlesCard(card, content, plainEnv())).map(({ name, card }) => {
				state.dropMainCard(name);
				return { toolCallId: card.toolCallId, title: card.title };
			}));

	/**
	 * Bug 406: main runs the approved commit again. Its approval lets it reach git, whose hook uses the approval up, so it counts
	 * once. Only main's own session file counts, and only while this process hands git the guard's hooks (bypassReason refuses
	 * every command that would leave them out). A work has its answer inside the refused call and always asks here.
	 */
	const approvedForHook = (key: string, ctx: Context): boolean => {
		const sessionFile = ctx.sessionManager.getSessionFile();
		return isMain && sessionFile !== undefined && process.env[GUARD_ENV_STATE] === dirs.state && state.hasApproval(key, sessionFile);
	};

	pi.on("tool_call", async (event, ctx) => {
		const cwd = ctx.cwd ?? process.cwd();
		if ((event.toolName === "write" || event.toolName === "edit") && typeof event.input.path === "string" && inGuardDirs(event.input.path, guarded, cwd)) {
			return { block: true, reason: "GIT_GUARD_BYPASS guard_files_changed" };
		}
		if (event.toolName === "eval" && typeof event.input.code === "string") {
			started.set(event.toolCallId, Date.now());
			const reason = evalBypassReason(event.input.code, guarded, undefined, event.input.language === "py" ? "py" : "js");
			return reason === null ? undefined : { block: true, reason: `GIT_GUARD_BYPASS ${reason}` };
		}
		if (event.toolName !== "bash" || typeof event.input.command !== "string") return;
		started.set(event.toolCallId, Date.now());
		const command = event.input.command;
		const reason = bypassReason(command, guarded);
		if (reason !== null) return { block: true, reason: `GIT_GUARD_BYPASS ${reason}` };
		const gitEnv = plainEnv();
		for (const plan of commitPlans(command, cwd)) {
			// Improvement 398: the engine's memory store, by the root the bridge put in this engine's own environment.
			if (plan.kind !== "scan" || inMemoryStore(plan.repo, process.env[GUARD_ENV_MEMORY], gitEnv)) continue;
			let target: ReturnType<typeof commitTarget>;
			try { target = commitTarget(plan.repo, plan.all, gitEnv); }
			catch { continue; }
			try {
				if (target.entries.length === 0 || state.hasPass(target.key) || approvedForHook(target.key, ctx)) continue;
				const outcome = await runGuardScan(scanCommand(packageRoot, target.repo, ["--scope", "staged"]), { cwd: target.repo, env: target.env });
				if (outcome.kind === "pass") { state.recordPass(target.key); continue; }
				if (outcome.kind === "disabled") continue;
				const decision = await decide({ key: target.key, mode: "commit", repoName: target.repo.split("/").pop() ?? "", outcome, at: Date.now(),
					sessionFile: ctx.sessionManager.getSessionFile() ?? null, repo: target.repo, content: { entries: target.entries, tips: [] } }, ctx, event.toolCallId);
				if (!decision.approved) return { block: true, reason: `GIT_GUARD_BLOCKED commit key=${target.key.slice(0, 12)}\n${decision.note}` };
			} finally { target.cleanup(); }
		}
		return undefined;
	});

	pi.on("tool_result", async (event, ctx) => {
		const since = started.get(event.toolCallId);
		if (since === undefined) return;
		started.delete(event.toolCallId);
		// Bug 399: only this session's own denials; a session without a file has none (its git reaches the hook sessionless).
		const sessionFile = ctx.sessionManager.getSessionFile();
		if (!sessionFile) return;
		// Bug 419: git of this call went through where an earlier card refused it; the gateway closes those cards.
		const cleared = isMain ? settledMainCards(since, sessionFile) : state.claimClearedCards(since, sessionFile).map(({ toolCallId, title }) => ({ toolCallId, title }));
		if (cleared.length > 0) {
			pi.appendEntry("zgw.git_guard_cleared", { cards: cleared });
			pi.rpc.emit("zgw.git_guard_cleared", { cards: cleared });
		}
		const [denial] = state.claimDenials(since, sessionFile);
		if (!denial) return;
		const decision = await decide(denial, ctx, event.toolCallId);
		return { content: [...event.content, { type: "text", text: `\nGIT_GUARD_BLOCKED ${denial.mode} key=${denial.key.slice(0, 12)}\n${decision.note}` }] };
	});

	/**
	 * Bug 399: git the engine process runs itself (memory commits) has no session, so its denials belong to no work. Main
	 * shows them as inbox cards through the non-blocking main path, as soon as they are written: it sweeps once at start
	 * and on every change of the denials folder. Claiming is a rename, so one main session shows each denial. Denials
	 * older than the 10-minute approval window are dropped without a card (GuardState.claimEngineDenials).
	 */
	if (!isMain) return;
	let watcher: FSWatcher | null = null;
	let current: Context | null = null;
	// Only the gateway sends this, right before main's message with the answer; a work's guard has no such handler.
	pi.rpc.handle(GIT_GUARD_ANSWER_RPC, (data) => {
		const { card, answer, at } = data as { card: string; answer: string; at: number }, sessionFile = current?.sessionManager.getSessionFile();
		if (sessionFile) state.answerCard(card, answer, at, sessionFile);
	});
	pi.on("session_start", (_event, ctx) => {
		current = ctx;
		watcher?.close();
		const sweep = () => {
			const failed = logFailure("engine denial card");
			try {
				const { fresh, stale } = state.claimEngineDenials();
				if (stale > 0) console.error(`git guard: dropped ${stale} engine denial(s) older than 10 minutes without a card`);
				for (const denial of fresh) decide(denial, ctx, undefined).catch(failed);
			}
			catch (error) { failed(error); }
		};
		const folder = join(dirs.state, "denials");
		mkdirSync(folder, { recursive: true, mode: 0o700 });
		watcher = watch(folder, sweep);
		watcher.on("error", (error) => { console.error(`git guard: denials watch failed: ${error.message}`); });
		sweep();
	});
	pi.on("session_shutdown", () => { watcher?.close(); watcher = null; });
}
