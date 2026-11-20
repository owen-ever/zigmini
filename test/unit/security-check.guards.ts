import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as SecurityCheckModule from "../../src/security-check.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 165 (the security check of user messages). They take the module as a parameter so
// the mutation run can execute them against a mutated copy of src/. Every secret-looking value is assembled at run time,
// so this file itself passes the repository security check.

export interface Modules { readonly check: typeof SecurityCheckModule }

const ROOT = join(import.meta.dir, "../..");
export const RULES = JSON.parse(readFileSync(join(ROOT, "src/security/secret-scan.rules.json"), "utf8")).rules;
export const ALLOW = JSON.parse(readFileSync(join(ROOT, "src/security/secret-scan.allow.json"), "utf8")).allow;

const join2 = (...parts: string[]) => parts.join("");
export const SAMPLES = {
	github: join2("gh", "p_", "Zq9".repeat(13)),
	home: join2("/Us", "ers/", "alice", "/project/notes.txt"),
	ip: join2("10.20", ".30.40"),
	email: join2("alice", "@", "corp-mail", ".net"),
	privateKey: join2("-----BEGIN ", "RSA PRIVATE", " KEY-----"),
	loopback: join2("127.0", ".0.1"),
	allowedEmail: join2("bob", "@", "example", ".com"),
	highEntropy: join2("api_key = \"", "aB3dE5gH7jK9mN1pQ3sT5vX7zA9cE1gI", "\""),
	lowEntropy: join2("api_key = \"", "a".repeat(40), "\""),
};

function checker(m: Modules) {
	return new m.check.SecurityChecker(RULES, ALLOW);
}

function withDir(run: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-security-check-"));
	return Promise.resolve(run(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "clean-text-has-no-findings", run: (m) => {
		deepStrictEqual(checker(m).scan(["안녕하세요. 오늘 할 일을 정리해 주세요.", "", "~/Developer/x 폴더를 보세요"]), []);
	} },
	{ name: "each-kind-is-counted-without-values", run: (m) => {
		const findings = checker(m).scan([`${SAMPLES.github} ${SAMPLES.home} ${SAMPLES.ip} ${SAMPLES.ip}`, `${SAMPLES.email}\n${SAMPLES.privateKey}`]);
		deepStrictEqual(findings.map((f) => [f.kind, f.count]), [["private-key", 1], ["token", 1], ["home-path", 1], ["internal-address", 2], ["email", 1]]);
		strictEqual(findings[0]!.label, "Private key");
		const text = JSON.stringify(findings);
		for (const value of [SAMPLES.github, SAMPLES.ip, SAMPLES.email, "alice"]) ok(!text.includes(value), "a value leaked");
	} },
	{ name: "allow-list-and-entropy-filter", run: (m) => {
		const c = checker(m);
		deepStrictEqual(c.scan([`${SAMPLES.loopback} ${SAMPLES.allowedEmail} ${SAMPLES.lowEntropy}`]), []);
		deepStrictEqual(c.scan([SAMPLES.highEntropy]).map((f) => [f.kind, f.count]), [["token", 1]]);
		// Exactly 3.5 bits (4 symbols x 1/8 and 8 symbols x 1/16) is at the rule's threshold and still counts.
		deepStrictEqual(c.scan([join2("api_key = \"", "aaaabbbbccccdddd", "efghijkl".repeat(2), "\"")]).map((f) => f.count), [1]);
		deepStrictEqual(c.scan([join2("127.255", ".255.255"), join2("128.0", ".0.1")]).map((f) => f.count), [1]);
		const malformed = new m.check.SecurityChecker(RULES, [{ cidr: "bad/8", reason: "test" }]);
		deepStrictEqual(malformed.scan([join2("0.1", ".2.3")]).map((f) => f.count), [1]);
		const everything = new m.check.SecurityChecker(RULES, [{ cidr: join2("0.0", ".0.0/0"), reason: "test" }]);
		deepStrictEqual(everything.scan([join2("10.20", ".30.41")]), []);
		const own = new m.check.SecurityChecker(RULES, [{ value: SAMPLES.github, reason: "test" }]);
		deepStrictEqual(own.scan([SAMPLES.github]), []);
	} },
	{ name: "unknown-rule-and-empty-match-are-safe", run: (m) => {
		const c = new m.check.SecurityChecker([{ id: "custom", severity: "secret", pattern: "x*", flags: "g" }, { id: "word", severity: "secret", pattern: "zz", flags: "y" }]);
		deepStrictEqual(c.scan(["axxa zz zz"]), [{ kind: "other", label: "Other security value", count: 3 }]);
		const stars = new m.check.SecurityChecker([{ id: "custom", severity: "secret", pattern: "x*" }]);
		deepStrictEqual(stars.scan(["ax"]).map((f) => f.count), [1]);
		strictEqual(m.check.findingSummary([{ kind: "token", label: "토큰·API 키", count: 2 }, { kind: "email", label: "이메일 주소", count: 1 }]), "토큰·API 키: 2, 이메일 주소: 1");
	} },
	{ name: "guard-default-on-off-file-and-persisted-set", run: (m) => withDir((dir) => {
		const file = join(dir, "security-check");
		const guard = new m.check.MessageGuard(checker(m), file);
		strictEqual(guard.enabled(), true);
		deepStrictEqual(guard.check([SAMPLES.github])?.map((f) => f.kind), ["token"]);
		strictEqual(guard.check(["hello"]), null);
		strictEqual(guard.set(false), false);
		strictEqual(readFileSync(file, "utf8"), "off\n");
		strictEqual(guard.check([SAMPLES.github]), null);
		strictEqual(new m.check.MessageGuard(checker(m), file).enabled(), false);
		guard.set(true);
		strictEqual(new m.check.MessageGuard(checker(m), file).enabled(), true);
		writeFileSync(file, "off");
		strictEqual(guard.enabled(), true, "the setting is read once, not per message");
		strictEqual(new m.check.MessageGuard(checker(m), null).enabled(), true);
	}) },
	{ name: "occurrences-carry-value-line-and-column", run: (m) => {
		const found = checker(m).occurrences(["first line", `ab ${SAMPLES.ip}\nx ${SAMPLES.highEntropy}`]);
		deepStrictEqual(found.map((o) => [o.kind, o.text, o.line, o.column]), [["token", 1, 2, 14], ["internal-address", 1, 1, 4]]);
		strictEqual(found[1]!.value, SAMPLES.ip);
		strictEqual(found[0]!.value, SAMPLES.highEntropy.slice(11, -1));
		deepStrictEqual(m.check.countFindings(found).map((f) => [f.kind, f.count]), [["token", 1], ["internal-address", 1]]);
	} },
	{ name: "hold-keeps-the-send-until-the-user-decides", run: async (m) => {
		const cards: string[] = [];
		const guard = new m.check.MessageGuard(checker(m), null, (h) => cards.push(h.id));
		let sent = 0;
		guard.holdOrPass("main", "answer", ["clean"], async () => { sent += 1; });
		strictEqual(guard.list().length, 0);
		let held: SecurityCheckModule.HeldMessage | null = null;
		throws(() => guard.holdOrPass("main", "answer", ["ok", SAMPLES.home], async () => { sent += 1; }), (error: unknown) => {
			ok(error instanceof m.check.SecurityCheckError);
			strictEqual(error.code, "security_check_blocked");
			held = error.held;
			ok(error.message.includes("Home folder path: 1"));
			ok(!error.message.includes("alice"));
			return true;
		});
		const info = held as unknown as SecurityCheckModule.HeldMessage;
		deepStrictEqual([info.conv, info.source, info.findings.map((f) => f.kind)], ["main", "answer", ["home-path"]]);
		deepStrictEqual(guard.list().map((h) => h.id), [info.id]);
		deepStrictEqual(cards, [info.id]);
		strictEqual(sent, 0);
		strictEqual(await guard.decide(info.id, true), "sent");
		strictEqual(sent, 1);
		strictEqual(await guard.decide(info.id, true), null);
		const dropped = guard.hold("c2", "message", guard.check([SAMPLES.ip])!, async () => { sent += 1; }, "draft text");
		strictEqual(dropped.draft, "draft text");
		strictEqual(await guard.decide(dropped.id, false), "dropped");
		strictEqual(sent, 1);
		deepStrictEqual(guard.list(), []);
	} },
	{ name: "held-api-lists-sends-drops-and-refuses", run: async (m) => {
		const guard = new m.check.MessageGuard(checker(m), null);
		const resolved: string[] = [];
		let sent = 0;
		const a = guard.hold("main", "message", guard.check([SAMPLES.ip])!, async () => { sent += 1; });
		const b = guard.hold("main", "message", guard.check([SAMPLES.ip])!, async () => { throw new Error("engine down"); });
		const base = `http://127.0.0.1:1${m.check.SECURITY_HELD_PATH}`;
		const call = (path: string, init?: RequestInit) => m.check.handleHeld(new Request(base + path, init), new URL(base + path), guard, (id, outcome) => resolved.push(`${id}:${outcome}`));
		const post = (id: string, body: unknown) => call(`/${id}`, { method: "POST", body: JSON.stringify(body) });
		deepStrictEqual(((await (await call(""))!.json()) as { held: { id: string }[] }).held.map((h) => h.id), [a.id, b.id]);
		strictEqual(await call("", { method: "POST" }), null);
		strictEqual((await call(`/${a.id}`))!.status, 200);
		strictEqual((await post(a.id, { send: "yes" }))!.status, 400);
		const ok1 = (await post(a.id, { send: true }))!;
		const state = await ok1.json() as { id: string; outcome: string; remembered: boolean };
		deepStrictEqual([ok1.status, state.id, state.outcome, state.remembered, sent], [200, a.id, "sent", false, 1]);
		strictEqual((await post(a.id, { send: true }))!.status, 200);
		strictEqual((await post(b.id, { send: true }))!.status, 502);
		deepStrictEqual(resolved, [`${a.id}:sent`, `${a.id}:sent`]);
		strictEqual(await m.check.handleHeld(new Request("http://x/api/other"), new URL("http://x/api/other"), guard, () => {}), null);
	} },
	{ name: "setting-api-get-put-and-errors", run: async (m) => {
		let on = true;
		const published: boolean[] = [];
		const guard = { enabled: () => on, set: (value: boolean) => (on = value) };
		const url = `http://127.0.0.1:1${m.check.SECURITY_CHECK_PATH}`;
		const put = (body: unknown) => new Request(url, { method: "PUT", body: JSON.stringify(body) });
		const call = (req: Request, trusted = true) => m.check.handleSecurityCheckSetting(req, trusted, guard, (v) => published.push(v));
		deepStrictEqual(await (await call(new Request(url)))!.json(), { enabled: true });
		strictEqual((await call(put({ enabled: false }), false))!.status, 403);
		strictEqual((await call(put({ enabled: "no" })))!.status, 400);
		strictEqual(await call(new Request(url, { method: "POST" })), null);
		deepStrictEqual(published, []);
		const res = (await call(put({ enabled: false })))!;
		strictEqual(res.status, 200);
		deepStrictEqual(await res.json(), { enabled: false });
		deepStrictEqual(published, [false]);
		strictEqual(on, false);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/security-check.ts", anchor: "export class SecurityChecker" },
	{ file: "src/security-check.ts", anchor: "export class MessageGuard" },
	{ file: "src/security-check.ts", anchor: "export async function handleSecurityCheckSetting" },
	{ file: "src/security-check.ts", anchor: "export function countFindings" },
	{ file: "src/security-check.ts", anchor: "export async function handleHeld" },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	check: await import(join(src, "security-check.ts")),
}) as Modules;
