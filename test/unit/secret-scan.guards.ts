import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { AllowEntry, Rule } from "../../scripts/secret-scan.ts";

// Mutation guard tests for the npm distribution Todo 5 scanner (scripts/secret-scan.ts). They take the module as a parameter
// so the mutation run can execute them against a mutated copy. Fixture values are assembled at runtime so this file holds no matching literal.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "scripts/secret-scan.ts";
export interface Modules { readonly scan: typeof import("../../scripts/secret-scan.ts") }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function redact", "export function* parseHistory", "export function scanHistoryLog",
	"export function isBinary", "export function parsePackList", "export function isFailing",
].map((anchor) => ({ file: SCRIPT_FILE, anchor })).concat([
	"export function entropy", "export function compileRules", "export function validateAllow", "export function ipv4ToInt", "export function inCidr",
	"export function isAllowed", "export function scanLine",
].map((anchor) => ({ file: "src/security/secret-rules.ts", anchor })));

export const RULES: readonly Rule[] = (JSON.parse(readFileSync(join(ROOT, "src/security/secret-scan.rules.json"), "utf8")) as { rules: Rule[] }).rules;
export const ALLOW: readonly AllowEntry[] = (JSON.parse(readFileSync(join(ROOT, "src/security/secret-scan.allow.json"), "utf8")) as { allow: AllowEntry[] }).allow;
export const GITHUB_TOKEN = `gh${"p_"}${"a1B2c3D4e5".repeat(4)}`;
export const PRIVATE_EMAIL = `alice.kim${"@"}mail.test.org`;

export function historyLog(commit: string, author: string, message: string[], file: string, start: number, added: string[]): string {
	return [`@@ZGW-COMMIT ${commit}`, `@@ZGW-AUTHOR ${author}`, "@@ZGW-MESSAGE", ...message, "", "@@ZGW-DIFF", "",
		`diff --git a/${file} b/${file}`, "index 1111111..2222222 100644", `--- a/${file}`, `+++ b/${file}`,
		`@@ -${start},2 +${start},${added.length + 1} @@ context`, " kept line", ...added.map((line) => `+${line}`), "-removed line"].join("\n");
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "rule-compilation-rejects-invalid-identity-severity-and-regex", run: ({ scan }) => {
		throws(() => scan.compileRules([{ id: "", severity: "secret", pattern: "x" }]), /secret_scan_rule_invalid/);
		throws(() => scan.compileRules([{ id: "bad", severity: "invalid" as "secret", pattern: "x" }]), /secret_scan_rule_invalid:bad/);
		throws(() => scan.compileRules([{ id: "bad", severity: "secret", pattern: "(" }]), /secret_scan_rule_invalid:bad/);
		strictEqual(scan.compileRules([{ id: "ok", severity: "personal", pattern: "x" }]).length, 1);
	} },
	{ name: "exposure-rules-catch-network-device-and-credential-values", run: ({ scan }) => {
		const rules = scan.compileRules(RULES);
		const samples: readonly [string, string][] = [
			...["", "RSA ", "EC ", "DSA ", "OPENSSH ", "ENCRYPTED "].map((kind): [string, string] => ["private-key", `${"-----BEGIN "}${kind}PRIVATE KEY-----`]),
			["ssh-public-key", `${["owner-fixture", "lan"].join(".")} ssh-${"ed25519"} ${"AbCd0123".repeat(8)}`],
			["ssh-public-key", `command="echo ok" ssh-${"rsa"} ${"AbCd0123".repeat(8)}`],
			...[[10, 9, 8, 7], [172, 19, 8, 7], [192, 168, 8, 7], [100, 65, 8, 7]].map((ip): [string, string] => ["ipv4", ip.join(".")]),
			...["fd12__7", "fc12_3456__7", "fe80__7%en0", "fe90__7", "fea0__7", "feb0__7"].map((ip): [string, string] => ["ipv6-internal", ip.replaceAll("_", ":")]),
			...["local", "lan", "internal", "home.arpa", "ts.net"].map((suffix): [string, string] => ["internal-host", ["owner-fixture", suffix].join(".")]),
			["internal-host", ["owner-fixture", "ts", "net", ""].join(".")],
			["internal-url", `http://${"owner-fixture"}:9123/path`],
			["device-serial", `serial = "${"fixtureSerial42"}"`],
			["adb-device", ["adb-fixtureSerial-random", "_adb-tls-connect", "_tcp"].join(".")],
			["github-token", `github_${"pat_"}${"AbCd0123".repeat(10)}`],
			["github-token", `gh${"o_"}${"AbCd0123".repeat(5)}`],
			["npm-token", `npm${"_"}${"AbCd0123".repeat(4)}AbCd`],
			["aws-access-key", `AS${"IA"}${"AB12".repeat(4)}`],
			["gcp-api-key", `AI${"za"}${"AbCd0".repeat(7)}`],
			["tailscale-key", `ts${"key-api-"}${"AbCd0123".repeat(5)}`],
			["credential-assignment", `password=${"short-fixture"}`],
			["credential-assignment", `session_id: "${"fixtureSession42"}"`],
			["authorization", `Authorization: ${"Bearer"} fixtureSession42`],
			["cookie-header", `Set-Cookie: ${"sid"}=fixtureSession42; Path=/; HttpOnly`],
			["email", PRIVATE_EMAIL],
			["phone-number", ["010", "9876", "5432"].join("-")],
			["phone-number", ["+82", "10", "9876", "5432"].join("-")],
			["phone-number", ["+82", "10", "9876", "5432"].join("")],
			["phone-number", ["+82", "2", "987", "5432"].join("-")],
		];
		for (const [id, text] of samples) ok(scan.scanLine(text, rules, ALLOW).some((hit) => hit.rule === id), id);
	} },
	{ name: "public-github-and-documentation-exemptions-do-not-hide-nearby-secrets", run: ({ scan }) => {
		const rules = scan.compileRules(RULES);
		const pub = "owen-ever https://github.com/owen-ever/zigmini-gateway 215776236+owen-ever@users.noreply.github.com";
		deepStrictEqual(scan.scanLine(pub, rules, ALLOW), []);
		deepStrictEqual(scan.scanLine(pub.toUpperCase(), rules, ALLOW), []);
		deepStrictEqual(scan.scanLine(`abcd${["010", "9876", "5432"].join("")}ef`, rules, ALLOW), []);
		deepStrictEqual(scan.scanLine("127.0.0.1 192.0.2.7 198.51.100.7 203.0.113.7 10.0.2.2 ::1 :: 2001:db8::7 http://localhost:9123", rules, ALLOW), []);
		ok(scan.scanLine(`${pub} ${GITHUB_TOKEN}`, rules, ALLOW).some((hit) => hit.rule === "github-token"));
		ok(scan.scanLine(`${"owen-ever"}@${"mail.test.org"}`, rules, ALLOW).some((hit) => hit.rule === "email"));
	} },
	{ name: "redact-keeps-four-characters-and-length", run: ({ scan }) => {
		strictEqual(scan.redact(GITHUB_TOKEN), `ghp_...(${GITHUB_TOKEN.length})`);
		strictEqual(scan.redact("abc"), "abc...(3)");
	} },
	{ name: "entropy-separates-random-from-repeated", run: ({ scan }) => {
		strictEqual(scan.entropy(""), 0);
		strictEqual(scan.entropy("aaaa"), 0);
		strictEqual(scan.entropy("abab"), 1);
		strictEqual(scan.entropy("abcd"), 2);
	} },
	{ name: "allow-entries-need-one-kind-and-a-reason", run: ({ scan }) => {
		strictEqual(scan.validateAllow([{ value: "x", reason: "fixture" }]).length, 1);
		throws(() => scan.validateAllow([{ value: "x", reason: " " }]), /secret_scan_allow_invalid:0/);
		throws(() => scan.validateAllow([{ value: "x", cidr: "1.2.3.0/24", reason: "two kinds" }]), /secret_scan_allow_invalid:0/);
		throws(() => scan.validateAllow([{ reason: "no kind" }]), /secret_scan_allow_invalid:0/);
	} },
	{ name: "cidr-matching-uses-the-prefix", run: ({ scan }) => {
		strictEqual(scan.ipv4ToInt("1.2.3.4"), 16909060);
		strictEqual(scan.ipv4ToInt("255.255.255.255"), 4294967295);
		strictEqual(scan.ipv4ToInt("1.2.3"), null);
		strictEqual(scan.ipv4ToInt("1.2.3.256"), null);
		strictEqual(scan.ipv4ToInt("1.2.3.1234"), null);
		strictEqual(scan.ipv4ToInt("1.2.3.0255"), null);
		strictEqual(scan.inCidr("127.9.8.7", "127.0.0.0/8"), true);
		strictEqual(scan.inCidr("128.0.0.1", "127.0.0.0/8"), false);
		strictEqual(scan.inCidr("192.0.2.255", "192.0.2.0/24"), true);
		strictEqual(scan.inCidr("192.0.3.0", "192.0.2.0/24"), false);
		strictEqual(scan.inCidr("0.0.0.0", "0.0.0.0/32"), true);
		strictEqual(scan.inCidr("0.0.0.1", "0.0.0.0/32"), false);
		strictEqual(scan.inCidr("8.8.8.8", "0.0.0.0/0"), true);
		strictEqual(scan.inCidr("8.8.8.9", "0.0.0.0/0"), true);
		strictEqual(scan.inCidr("8.8.8.8", "8.8.8.8/abc"), false);
		strictEqual(scan.inCidr("not-an-ip", "0.0.0.0/0"), false);
		strictEqual(scan.inCidr("8.8.8.8", "8.8.8.0/33"), false);
		strictEqual(scan.inCidr("8.8.8.8", "8.8.8.0/-1"), false);
	} },
	{ name: "allow-list-matches-value-cidr-and-domain-only-for-their-rule", run: ({ scan }) => {
		const allow = [{ value: "keepme", reason: "r" }, { cidr: "10.0.2.0/24", reason: "r" }, { domain: "example.com", reason: "r" }];
		strictEqual(scan.isAllowed("github-token", "keepme", allow), true);
		strictEqual(scan.isAllowed("github-token", "keepme2", allow), false);
		strictEqual(scan.isAllowed("ipv4", "10.0.2.15", allow), true);
		strictEqual(scan.isAllowed("ipv4", "10.0.3.15", allow), false);
		strictEqual(scan.isAllowed("jwt", "10.0.2.15", allow), false);
		strictEqual(scan.isAllowed("email", `bob${"@"}Example.COM`, allow), true);
		strictEqual(scan.isAllowed("email", `bob${"@"}mail.example.com`, allow), true);
		strictEqual(scan.isAllowed("email", `bob${"@"}badexample.com`, allow), false);
		strictEqual(scan.isAllowed("personal-domain", "example.com", allow), false);
	} },
	{ name: "fixture-exemptions-require-the-exact-rule-value-and-source-path", run: ({ scan }) => {
		const allow = [{ value: "fixture", rule: "credential-assignment", files: ["test/a.ts", ".omo/evidence/"], reason: "synthetic fixture" }];
		strictEqual(scan.isAllowed("credential-assignment", "fixture", allow, "test/a.ts"), true);
		strictEqual(scan.isAllowed("credential-assignment", "fixture", allow, ".omo/evidence/run.json"), true);
		strictEqual(scan.isAllowed("credential-assignment", "fixture", allow), false);
		strictEqual(scan.isAllowed("credential-assignment", "fixture", allow, "src/a.ts"), false);
		strictEqual(scan.isAllowed("credential-assignment", "fixture2", allow, "test/a.ts"), false);
		strictEqual(scan.isAllowed("github-token", "fixture", allow, "test/a.ts"), false);
		deepStrictEqual(scan.scanLine(`${"password"}=fixture`, scan.compileRules(RULES), allow, "test/a.ts"), []);
		strictEqual(scan.scanLine(`${"password"}=fixture`, scan.compileRules(RULES), allow, "src/a.ts").length, 1);
	} },
	{ name: "scan-line-applies-group-entropy-and-allow", run: ({ scan }) => {
		const rules = scan.compileRules(RULES);
		const allow = scan.validateAllow(ALLOW);
		deepStrictEqual(scan.scanLine(`token: ${GITHUB_TOKEN}`, rules, allow).map((hit) => [hit.rule, hit.severity, hit.value]), [["github-token", "secret", GITHUB_TOKEN]]);
		const random = "Qw7Zp2Lk9Xr4Tb6Nm1Vc8Hs3Jd5Fg0Ay";
		deepStrictEqual(scan.scanLine(`api_key = "${random}"`, rules, allow).map((hit) => hit.value), [random]);
		deepStrictEqual(scan.scanLine(`api_key = "${"a".repeat(40)}"`, rules, allow), []);
		deepStrictEqual(scan.scanLine(`listen 127.0.0.1 and 192.0.2.7 for ${"bob"}@example.com`, rules, allow), []);
		deepStrictEqual(scan.scanLine("val x = this@ConnectionService.applicationContext", rules, allow), []);
		const fixture = allow.find((entry) => entry.value?.startsWith("ghp_"))?.value;
		ok(fixture);
		deepStrictEqual(scan.scanLine(`token=${fixture}`, rules, allow), []);
		deepStrictEqual(scan.scanLine(`a ${PRIVATE_EMAIL} b ${PRIVATE_EMAIL}`, rules, allow).map((hit) => hit.rule), ["email", "email"]);
		const threshold = scan.compileRules([{ id: "t", severity: "secret", pattern: "v=(\\w+)", group: 1, minEntropy: 2 }]);
		deepStrictEqual(scan.scanLine("v=abcd v=abab", threshold, []).map((hit) => hit.value), ["abcd"]);
	} },
	{ name: "history-keeps-added-lines-with-file-line-and-commit", run: ({ scan }) => {
		const log = historyLog("c0ffee", "A <a@b.test>", ["subject"], "src/a.ts", 10, ["one", `two ${GITHUB_TOKEN}`]);
		const chunks = [...scan.parseHistory(log)];
		deepStrictEqual(chunks.filter((chunk) => chunk.field === "diff").map((chunk) => [chunk.commit, chunk.file, chunk.line, chunk.text]),
			[["c0ffee", "src/a.ts", 11, "one"], ["c0ffee", "src/a.ts", 12, `two ${GITHUB_TOKEN}`]]);
		deepStrictEqual(chunks.filter((chunk) => chunk.field === "message").map((chunk) => chunk.text), ["subject", ""]);
		deepStrictEqual(chunks.filter((chunk) => chunk.field === "author"), []);
		const tricky = historyLog("beef", "A <a@b.test>", ["m"], "x.txt", 1, ["++ not a header", "after"]);
		deepStrictEqual([...scan.parseHistory(tricky)].filter((chunk) => chunk.field === "diff").map((chunk) => [chunk.file, chunk.line, chunk.text]),
			[["x.txt", 2, "++ not a header"], ["x.txt", 3, "after"]]);
		const twoHunks = ["@@ZGW-COMMIT f00d", "@@ZGW-AUTHOR A", "@@ZGW-MESSAGE", "m", "@@ZGW-DIFF", "diff --git a/z b/z", "--- a/z", "+++ b/z",
			"@@ -1 +1,2 @@", " a", "+b", "@@ -40,2 +41,2 @@ ctx", " c", "+d"].join("\n");
		deepStrictEqual([...scan.parseHistory(twoHunks)].filter((chunk) => chunk.field === "diff").map((chunk) => [chunk.line, chunk.text]), [[2, "b"], [42, "d"]]);
		const deleted = ["@@ZGW-COMMIT dead", "@@ZGW-AUTHOR A", "@@ZGW-MESSAGE", "m", "@@ZGW-DIFF", "diff --git a/y b/y", "--- a/y", "+++ /dev/null",
			"@@ -1 +0,0 @@", `-${GITHUB_TOKEN}`].join("\n");
		deepStrictEqual([...scan.parseHistory(deleted)].filter((chunk) => chunk.field === "diff"), []);
	} },
	{ name: "history-checks-messages-and-diffs-but-skips-author-metadata", run: ({ scan }) => {
		const rules = scan.compileRules(RULES);
		const log = [
			historyLog("c1", `Alice <${PRIVATE_EMAIL}> ${GITHUB_TOKEN}`, [`leak ${GITHUB_TOKEN}`, `mail ${PRIVATE_EMAIL}`], "f.ts", 1, [`mail ${PRIVATE_EMAIL}`]),
			historyLog("c2", "Bob <b@b.test>", ["clean"], "g.ts", 5, [GITHUB_TOKEN]),
		].join("\n");
		const result = scan.scanHistoryLog(log, rules, []);
		strictEqual(result.commits, 2);
		deepStrictEqual(result.findings.map((f) => [f.commit, f.field, f.rule, f.severity, f.file ?? null, f.line ?? null, f.redacted]), [
			["c1", "message", "github-token", "secret", null, null, scan.redact(GITHUB_TOKEN)],
			["c1", "message", "email", "personal", null, null, scan.redact(PRIVATE_EMAIL)],
			["c1", "diff", "email", "personal", "f.ts", 2, scan.redact(PRIVATE_EMAIL)],
			["c2", "diff", "github-token", "secret", "g.ts", 6, scan.redact(GITHUB_TOKEN)],
		]);
		ok(!JSON.stringify(result).includes(GITHUB_TOKEN));
		ok(!JSON.stringify(result).includes(PRIVATE_EMAIL));
	} },
	{ name: "history-personal-is-reported-not-failing", run: ({ scan }) => {
		const base = { rule: "r", field: "file", redacted: "x" } as const;
		strictEqual(scan.isFailing({ ...base, severity: "personal", source: "history" }), false);
		strictEqual(scan.isFailing({ ...base, severity: "secret", source: "history" }), true);
		strictEqual(scan.isFailing({ ...base, severity: "personal", source: "pack" }), true);
		strictEqual(scan.isFailing({ ...base, severity: "personal", source: "apk-sources" }), true);
	} },
	{ name: "bug-832-a-server-name-in-code-is-no-finding", run: ({ scan }) => {
		const rules = scan.compileRules(RULES), name = ["after", "lan"].join("."), address = [10, 9, 8, 7].join("."), line = `${name} ${address}`;
		const asked: number[][] = [];
		const found = (code: boolean) => scan.scanLine(line, rules, [], "a.ts", (start, end) => { asked.push([start, end]); return code; }).map((hit) => hit.value);
		deepStrictEqual([found(true), found(false)], [[address], [address, name]]);
		deepStrictEqual(asked, [[0, name.length], [0, name.length]], "only a server name asks whether it is code");
		const dir = mkdtempSync(join(tmpdir(), "zgw-secret-scan-code-"));
		try {
			writeFileSync(join(dir, "a.ts"), `// one\nif (${name}) stop();\nopen("${name}");\n`);
			writeFileSync(join(dir, "a.md"), `${name}\n`);
			deepStrictEqual(scan.scanFiles(dir, ["a.ts", "a.md"], "pack", rules, []).findings.map(({ rule, file, line: at }) => [rule, file, at]),
				[["internal-host", "a.ts", 3], ["internal-host", "a.md", 1]]);
		} finally { rmSync(dir, { recursive: true, force: true }); }
	} },
	{ name: "pack-lists-and-binary-detection", run: ({ scan }) => {
		deepStrictEqual(scan.parsePackList(JSON.stringify([{ files: [{ path: "a.ts" }, { path: "b/c.ts" }] }])), ["a.ts", "b/c.ts"]);
		throws(() => scan.parsePackList(JSON.stringify([{ files: [{ size: 1 }] }])), /secret_scan_pack_list_invalid/);
		throws(() => scan.parsePackList("[]"), /secret_scan_pack_list_invalid/);
		deepStrictEqual(scan.parsePackList("bun pack v1.4.2\n\npacked 0.62KB package.json\npacked 1KB dir/a b.ts\nTotal files: 2\n"), ["package.json", "dir/a b.ts"]);
		deepStrictEqual(scan.parsePackList("a.ts\n\n  b.ts  \n"), ["a.ts", "b.ts"]);
		deepStrictEqual(scan.parsePackList("bun pack v1.4.2\npacked 1KB only.ts\n"), ["only.ts"]);
		strictEqual(scan.isBinary(new Uint8Array([0, 65])), true);
		const beyond = new Uint8Array(9000).fill(65);
		beyond[8000] = 0;
		strictEqual(scan.isBinary(beyond), false);
		strictEqual(scan.isBinary(new Uint8Array([65, 66, 0, 67])), true);
		strictEqual(scan.isBinary(new TextEncoder().encode("plain text")), false);
		const late = new Uint8Array(9000).fill(65);
		late[8500] = 0;
		strictEqual(scan.isBinary(late), false);
		const edge = new Uint8Array(8000).fill(65);
		edge[7999] = 0;
		strictEqual(scan.isBinary(edge), true);
	} },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ scan: await import(join(root, "scripts/secret-scan.ts")) as Modules["scan"] });
