// Reproduction of "allowed on the Git card, caught again in another file" against the worktree's current code.
// Usage: bun repro.ts <worktree>. Prints one JSON line per step; values never printed (only rule names and booleans).
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = process.argv[2]!;
const guard = await import(join(ROOT, "src/security/git-guard.ts"));
const ext = (await import(join(ROOT, "host/omo-bridge/git-guard.ts"))).default;

const TERM = ["zz", "repro", "term", "5e22"].join("-");
const CRED_A = ["Fixture", "Value", "01"].join("");
const CRED_B = ["Fixture", "Value", "02"].join("");
const MAIL = ["dev", "corp-fixture.io"].join("@");
const IP = ["10", "20", "30", "40"].join(".");
const KEY = ["pass", "word"].join("");

const temp = mkdtempSync(join(tmpdir(), "zgw-repro-5e22-"));
const home = join(temp, "home");
mkdirSync(join(home, "data"), { recursive: true });
const baselineFile = join(temp, "baseline.json");
const writeBaseline = (allow: { value: string; scopes: string[] }[]) => {
	writeFileSync(baselineFile, JSON.stringify({ schemaVersion: 1, baselineId: "fixture", revision: 1, terms: [TERM], home: "/var/empty/fixture-owner",
		user: "fixture-owner", allow, exportedAt: new Date(0).toISOString(), gatewayVersion: "0.0.0" }), { mode: 0o600 });
	chmodSync(baselineFile, 0o600);
};
writeBaseline([]);
const { hooks, state } = guard.guardDirs(home);
guard.writeGuardHooks(hooks, process.execPath, join(ROOT, "host", "git-guard", "hook.ts"));
const baseEnv: NodeJS.ProcessEnv = {
	PATH: process.env.PATH, HOME: process.env.HOME, USER: process.env.USER, LOGNAME: process.env.LOGNAME, TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8",
	ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_PORT: "9", ZGW_SECURITY_BASELINE_FILE: baselineFile,
	ZGW_REPO_SECURITY_CHECK_FILE: join(home, "data", "repo-security-check"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
	GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
};
Object.assign(process.env, baseEnv);
const guarded = (extra: NodeJS.ProcessEnv = {}) => ({ ...baseEnv, ...guard.guardEnv({}, hooks, state, ROOT), ...extra });
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: baseEnv, encoding: "utf8" }).trim();
let n = 0;
const repo = () => {
	const dir = join(temp, `repo-${n++}`);
	mkdirSync(dir);
	git(dir, "init", "-q", "-b", "dev");
	writeFileSync(join(dir, "README.md"), "fixture\n");
	git(dir, "add", ".");
	git(dir, "commit", "-q", "-m", "init");
	return dir;
};
const log = (row: Record<string, unknown>) => console.log(JSON.stringify(row));

/** The real extension of a work session whose card answer is `answer`; returns what the card showed. */
function workExtension(pick: (options: string[]) => string, sessionFile: string) {
	const handlers = new Map<string, (e: unknown, c: unknown) => unknown>();
	const asked: { title: string; options: string[]; answer: string }[] = [];
	ext({ sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "w1" }, on: (name: string, h: never) => { handlers.set(name, h); },
		appendEntry: () => {}, rpc: { emit: () => {} }, sendMessage: () => {} } as never);
	const ctx = (cwd: string) => ({ cwd, sessionManager: { getSessionFile: () => sessionFile, getEntries: () => [] },
		ui: { select: async (title: string, options: string[]) => { const answer = pick(options); asked.push({ title, options, answer }); return answer; } } });
	return { handlers, asked, ctx };
}

const cases: { kind: string; a: string; b: string; ruleExpect: string }[] = [
	{ kind: "baseline term", a: `note ${TERM}\n`, b: `other ${TERM}\n`, ruleExpect: "private-list" },
	{ kind: "secret rule (same value)", a: `${KEY} = "${CRED_A}"\n`, b: `cfg.${KEY} = "${CRED_A}"\n`, ruleExpect: "credential-assignment" },
	{ kind: "email", a: `mail ${MAIL}\n`, b: `to ${MAIL}\n`, ruleExpect: "email" },
	{ kind: "ipv4", a: `host ${IP}\n`, b: `addr ${IP}\n`, ruleExpect: "ipv4" },
];

try {
	// Path 1: the Git card's only approval ("Proceed this time") does not carry over to another file.
	for (const c of cases) {
		const dir = repo();
		writeFileSync(join(dir, "a.txt"), c.a);
		git(dir, "add", "a.txt");
		const session = `/s/${n}.jsonl`;
		writeBaseline([]);
		const work = workExtension((options) => options.includes("Allow and proceed") ? "Allow and proceed" : "Proceed this time", session);
		const verdict = await work.handlers.get("tool_call")!({ toolName: "bash", toolCallId: "c1", input: { command: "git commit -m a" } }, work.ctx(dir));
		const card = work.asked[0];
		const shown = card && typeof guard.takeGuardAllow === "function" ? guard.takeGuardAllow(card.title) : { title: card?.title ?? "", allow: null };
		const cardShowsValue = [TERM, CRED_A, MAIL, IP].some((v) => shown.title.includes(v));
		const cardMarksValue = /\n {6,}\^+\n/.test(shown.title);
		// The gateway's part of "Allow and proceed": keep the card's values for the repository check (baseline export).
		if (card?.answer === "Allow and proceed" && shown.allow) writeBaseline(shown.allow.values.map(({ value }: { value: string }) => ({ value, scopes: ["transport", "repo"] })));
		const committedA = verdict === undefined && spawnSync("git", ["commit", "-q", "-m", "a"], { cwd: dir, env: guarded({ PI_SESSION_FILE: session }) }).status === 0;
		writeFileSync(join(dir, "b.txt"), c.b);
		git(dir, "add", "b.txt");
		const b = spawnSync("git", ["commit", "-q", "-m", "b"], { cwd: dir, env: guarded({ PI_SESSION_FILE: session }), encoding: "utf8" });
		log({ path: "git-card-answer", kind: c.kind, cardShown: card !== undefined, cardOptions: card?.options, answer: card?.answer, cardShowsValue, cardMarksValue,
			cardMentionsRule: card?.title.includes(c.ruleExpect) ?? false, fileACommitted: committedA, fileBRefusedAgain: b.status !== 0,
			modelTextHoldsValue: [TERM, CRED_A, MAIL, IP].some((v) => b.stderr.includes(v)) });
	}
	// Path 2: a value remembered by the message hold card ("transport" scope only) is not allowed for the repository scan.
	const scope = (scopes: string[]) => {
		writeBaseline([{ value: MAIL, scopes }]);
		const dir = repo();
		writeFileSync(join(dir, "b.txt"), `to ${MAIL}\n`);
		git(dir, "add", "b.txt");
		return spawnSync("git", ["commit", "-q", "-m", "b"], { cwd: dir, env: guarded({ PI_SESSION_FILE: "/s/scope.jsonl" }) }).status !== 0;
	};
	log({ path: "message-card-remember", scopes: ["transport"], fileBRefused: scope(["transport"]) });
	log({ path: "message-card-remember", scopes: ["transport", "repo"], fileBRefused: scope(["transport", "repo"]) });
	// Path 3: a secret rule's allow unit is the value after the keyword, so another value is another unit.
	writeBaseline([{ value: CRED_A, scopes: ["transport", "repo"] }]);
	for (const [label, value] of [["same value", CRED_A], ["other value", CRED_B]] as const) {
		const dir = repo();
		writeFileSync(join(dir, "b.txt"), `${KEY}: "${value}"\n`);
		git(dir, "add", "b.txt");
		const refused = spawnSync("git", ["commit", "-q", "-m", "b"], { cwd: dir, env: guarded({ PI_SESSION_FILE: "/s/unit.jsonl" }) }).status !== 0;
		log({ path: "secret-rule-unit", allowed: "value of file A", fileB: label, fileBRefused: refused });
	}
} finally {
	rmSync(temp, { recursive: true, force: true });
}
