/**
 * Bug 812: screen QA of main's git security card after main's turn has ended. Starts the isolated inbox server (temp home, own
 * ports, contract engine, scripted model) with an invented value on the private list and a temp repository that has it staged.
 * In the browser, send the printed "say" line in the chat: main's commit is refused, the card opens and the turn ends. Answer the
 * card in the inbox, then send "again": the same commit runs once more. The head of the repository is compared every second;
 * when it changes, GUARD_QA_COMMIT is printed and other content with the same value is staged, so the next "again" opens a new
 * card. Leave that one alone to see what stays after its time (<card-ms>, ten minutes in an installed gateway).
 * The scan asks the installed gateway for its baseline revision, which differs here, so the cards say "check failed".
 * (The user's own git settings stay in effect; the fixture only sets the author.)
 *
 *   bun run heavy test --clean-env -- bun .omo/evidence/b8b9b24d/812/guard-card-web-qa.ts <checkout> <stop-file> <en|ko> <card-ms>
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [checkout, stopFile, language, cardMs] = process.argv.slice(2);
if (!checkout || !stopFile || !language || !cardMs) throw new Error("usage: guard-card-web-qa.ts <checkout> <stop-file> <en|ko> <card-ms>");
const root = resolve(checkout);
const { startInboxServer } = await import(join(root, "test/fixtures/inbox-server.ts"));
const TERM = "zz-guard-qa-812";
const temp = mkdtempSync(join(tmpdir(), "zgw-guard-qa-"));
const baseline = join(temp, "baseline.json");
writeFileSync(baseline, JSON.stringify({ schemaVersion: 1, baselineId: "qa", revision: 1, terms: [TERM], home: "/var/empty/fixture-owner",
	user: "fixture-owner", allow: [], exportedAt: new Date(0).toISOString(), gatewayVersion: "0.0.0" }), { mode: 0o600 });
chmodSync(baseline, 0o600);
const gitEnv = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
const repo = join(temp, "sample");
mkdirSync(repo);
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, env: { ...process.env, ...gitEnv }, encoding: "utf8" }).trim();
git("init", "-q", "-b", "dev");
writeFileSync(join(repo, "README.md"), "fixture\n");
git("add", ".");
git("commit", "-q", "-m", "init");
writeFileSync(join(repo, "file.txt"), `value ${TERM}\n`);
git("add", "file.txt");
const server = await startInboxServer({
	modelFixture: join(root, "test/fixtures/git-guard-model.ts"),
	inheritedEnv: { ...process.env, ...gitEnv, ZGW_SECURITY_BASELINE_FILE: baseline },
	env: { ZGW_OMO_PERMISSION_PRESET: "full-access" },
	approvalTimeoutMs: Number(cardMs),
});
const saved = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language }) });
if (!saved.ok) throw new Error(`language:${saved.status}`);
const stopped = Promise.withResolvers<void>();
let head = git("log", "--format=%s", "-n", "1");
const watch = setInterval(() => {
	const now = git("log", "--format=%s", "-n", "1");
	if (now !== head) {
		console.log(`GUARD_QA_COMMIT ${JSON.stringify({ before: head, now })}`);
		writeFileSync(join(repo, "file.txt"), `other ${TERM}\n`);
		git("add", "file.txt");
	}
	head = now;
	if (existsSync(stopFile)) stopped.resolve();
}, 1000);
const limit = setTimeout(() => stopped.resolve(), 40 * 60_000);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stopped.resolve());
console.log(`GUARD_QA_READY ${JSON.stringify({ language, webUrl: server.webUrl, say: `ZGW_GIT_GUARD_E2E first ${repo}`, again: `ZGW_GIT_GUARD_E2E again ${repo}` })}`);
await stopped.promise;
clearInterval(watch);
clearTimeout(limit);
await server.stop();
rmSync(temp, { recursive: true, force: true });
console.log("GUARD_QA_CLEANED");
