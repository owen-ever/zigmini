// Isolated gateway walkthrough for work 5e22b96e. Usage: bun e2e.ts <worktree> <control-dir>.
// Writes <control-dir>/card-ready (web URL) and waits for <control-dir>/card-shot, then <control-dir>/allow-ready and
// <control-dir>/allow-shot, so a browser can capture the inbox card and the allow list. Prints E2E_* lines without values.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [ROOT, CONTROL] = process.argv.slice(2) as [string, string];
const { cleanupInbox, startInboxServer } = await import(join(ROOT, "test/fixtures/inbox-server.ts"));
const { freePort } = await import(join(ROOT, "test/contract/harness.ts"));
const guard = await import(join(ROOT, "src/security/git-guard.ts"));

const VALUE = ["Fixture", "Card", "Value", "5e22"].join("");
const KEY = ["pass", "word"].join("");
const log = (name: string, data: unknown) => console.log(`${name} ${JSON.stringify(data)}`);
const waitFile = (file: string, ms: number) => new Promise<void>((done, fail) => {
	const finish = () => { watcher.close(); clearTimeout(timer); };
	const watcher = watch(CONTROL, () => { if (existsSync(file)) { finish(); done(); } });
	const timer = setTimeout(() => { finish(); fail(new Error(`no ${file} within the wait`)); }, ms);
	if (existsSync(file)) { finish(); done(); }
});
type Decision = { id: string; revision: number; scope: string; status: string; permission: boolean; payload: Record<string, unknown> };
const decisionOf = (e: { type: string; data: unknown }) => e.type === "decision.updated" ? (e.data as { decision: Decision }).decision : undefined;

const temp = mkdtempSync(join(tmpdir(), "zgw-5e22-e2e-"));
const gitEnv = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid",
	GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
const repo = (name: string, file: string, content: string) => {
	const dir = join(temp, name);
	mkdirSync(dir);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, env: { ...process.env, ...gitEnv } });
	git("init", "-q", "-b", "dev");
	writeFileSync(join(dir, "README.md"), "fixture\n");
	git("add", ".");
	git("commit", "-q", "--no-verify", "-m", "init");
	writeFileSync(join(dir, file), content);
	git("add", file);
	return dir;
};
const subject = (dir: string) => execFileSync("git", ["-C", dir, "log", "--format=%s", "-n", "1"], { encoding: "utf8" }).trim();
const leak = repo("leak", "config.ts", `export const config = {\n\t${KEY}: "${VALUE}",\n\tretries: 3,\n};\n`);
const markers = join(temp, "markers");
mkdirSync(markers);
writeFileSync(join(markers, "go"), "go\n");
writeFileSync(join(markers, "release"), "release\n");

const server = await startInboxServer({ modelFixture: join(ROOT, "test/fixtures/git-guard-model.ts"),
	inheritedEnv: { ...process.env, ...gitEnv, ZGW_PORT: String(freePort()) } });
const sockets: unknown[] = [];
let allowing = true;
try {
	const device = await server.pair();
	const socket = await device.connect();
	sockets.push(socket);
	const answer = (d: Decision, value: string) => device.request(`/api/decisions/${d.id}/answer`, { method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ expectedRevision: d.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value } }) });
	const handled = new Set<string>();
	void (async () => {
		let from = socket.events.length;
		while (allowing) {
			const event = await socket.wait((e: never) => { const d = decisionOf(e); return d !== undefined && d.permission && d.status === "pending" && !handled.has(d.id); }, from, 400_000).catch(() => null);
			if (event === null) return;
			const d = decisionOf(event)!;
			handled.add(d.id);
			from = socket.events.indexOf(event) + 1;
			if (allowing) await answer(d, "Allow once");
		}
	})();
	const guardCard = (from: number, scope: string) => socket.wait((e: never) => {
		const d = decisionOf(e);
		return d !== undefined && !d.permission && d.status === "pending" && String(d.payload.title ?? "").startsWith("Git security check:") && d.scope.startsWith(scope);
	}, from, 180_000).then((e: never) => decisionOf(e)!);

	// 1. A work session commits a file with a password: the inbox card shows the found text in its lines.
	const workCard = guardCard(socket.events.length, "work:");
	const done = server.waitRpc("work done", (e: { type: string; message?: unknown }) => e.type === "message_end" && JSON.stringify(e.message ?? "").includes("ZGW_GIT_GUARD_WORK_DONE"), server.rpcEvents.length, 300_000);
	socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_GIT_GUARD_WORK ${leak} ${server.harness.workDir} ${join(markers, "go")} ${join(markers, "release")}` } }));
	const card = await workCard;
	const shown = { title: card.payload.title, options: card.payload.options, detailHasValue: String(card.payload.detail).includes(VALUE),
		detailHasLine: String(card.payload.detail).includes(`+ 2 |  ${KEY}: "${VALUE}",`), detailHasMarks: /\n {6,}\^+/.test(String(card.payload.detail)),
		detailHasAllowLine: String(card.payload.detail).includes(guard.GUARD_ALLOW_PREFIX), committed: subject(leak) !== "init" };
	log("E2E_CARD", shown);
	const api = await (await device.request(`/api/decisions/${card.id}`)).json() as Decision;
	log("E2E_CARD_API", { status: api.status, detailHasValue: String(api.payload.detail).includes(VALUE), options: api.payload.options });
	writeFileSync(join(CONTROL, "card-ready"), `${server.webUrl}\n`);
	await waitFile(join(CONTROL, "card-shot"), 900_000);

	// 2. "Allow and proceed": the gateway keeps the value, the work's retried commit runs.
	const status = (await answer(card, "Allow and proceed")).status;
	const said = JSON.stringify((await done).message ?? "");
	const allowed = await (await fetch(`${server.webUrl}/api/settings/security-check/allowed-values`)).json() as { revision: number; values: { id: string; value: string; scopes: string[] }[] };
	const entry = allowed.values.find((v) => v.value === VALUE);
	log("E2E_ALLOW", { answerStatus: status, workSaid: said.match(/ZGW_GIT_GUARD_WORK_DONE \w+ \w+/)?.[0], committed: subject(leak), kept: entry !== undefined, scopes: entry?.scopes });
	writeFileSync(join(CONTROL, "allow-ready"), `${server.webUrl}\n`);
	await waitFile(join(CONTROL, "allow-shot"), 900_000);

	// 3. Another repository and file with the same value: the session hook passes it without a card.
	const { hooks, state } = guard.guardDirs(server.harness.home);
	const hookEnv: NodeJS.ProcessEnv = { ...process.env, ...gitEnv, ...guard.guardEnv({}, hooks, state, ROOT, null, Number(new URL(server.webUrl).port)),
		ZIGMINI_HOME: server.harness.home, ZGW_HOME: server.harness.home, PI_SESSION_FILE: join(temp, "other-session.jsonl") };
	delete hookEnv.ZGW_SECURITY_BASELINE_FILE;
	const other = repo("other", "notes.md", `# Notes\n\nlogin ${KEY}: "${VALUE}"\n`);
	const passed = spawnSync("git", ["-C", other, "commit", "-q", "-m", "other"], { env: hookEnv, encoding: "utf8" });
	log("E2E_OTHER_FILE", { exit: passed.status, committed: subject(other), stderrHasValue: passed.stderr.includes(VALUE) });

	// 4. Delete the value from the allow list: the same value is refused again.
	const del = await fetch(`${server.webUrl}/api/settings/security-check/allowed-values/${encodeURIComponent(entry!.id)}`, { method: "DELETE",
		headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedRevision: allowed.revision }) });
	writeFileSync(join(other, "again.md"), `${KEY}=${VALUE}\n`);
	execFileSync("git", ["-C", other, "add", "again.md"], { env: { ...process.env, ...gitEnv } });
	const refused = spawnSync("git", ["-C", other, "commit", "-q", "-m", "again"], { env: hookEnv, encoding: "utf8" });
	log("E2E_DELETED", { deleteStatus: del.status, exit: refused.status, committed: subject(other), stderrNamesRule: refused.stderr.includes("credential-assignment again.md:1"), stderrHasValue: refused.stderr.includes(VALUE) });

	// 5. Where the value is: never in the gateway log or the agent's tool results and replies.
	const agentSaw = JSON.stringify(server.rpcEvents.filter((e: { type: string }) => e.type === "tool_execution_end" || e.type === "message_end")).includes(VALUE);
	log("E2E_TRACES", { gatewayLogHasValue: server.log().includes(VALUE), mainAgentSawValue: agentSaw });
	allowing = false;
} catch (error) {
	console.log(`E2E_FAILED ${error instanceof Error ? error.message : String(error)}`);
	console.log(server.log().slice(-4000).replaceAll(VALUE, "<value>"));
	process.exitCode = 1;
} finally {
	allowing = false;
	await cleanupInbox(server, sockets as never);
	rmSync(temp, { recursive: true, force: true });
	log("E2E_CLEANUP", { gatewayHomeRemoved: !existsSync(server.harness.home), tempRemoved: !existsSync(temp) });
}
