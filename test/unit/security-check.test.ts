import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { DecisionService } from "../../src/decisions.ts";
import { Store } from "../../src/store.ts";
import { SAMPLES } from "./security-check.guards.ts";
import * as check from "../../src/security-check.ts";
import { ALLOW, GUARDS, RULES } from "./security-check.guards.ts";

for (const guard of GUARDS) test(`improvement 165 guard: ${guard.name}`, () => guard.run({ check }));

test("the security check setting file defaults to <data dir>/security-check", () => {
	expect(runtimePaths({ ZIGMINI_HOME: "/nonexistent-home" }).securityCheckFile).toBe("/nonexistent-home/data/security-check");
	expect(runtimePaths({ ZIGMINI_HOME: "/nonexistent-home", ZGW_SECURITY_CHECK_FILE: "/x/sc" }).securityCheckFile).toBe("/x/sc");
});

// The input path list of the report: every place that hands user text to omo must be one of these, and each is guarded.
test("every omo prompt and decision answer entry goes through the message guard", () => {
	const src = (file: string) => readFileSync(join(import.meta.dir, "../../src", file), "utf8");
	const hub = src("hub.ts");
	const prompts = [...hub.matchAll(/this\.prompt\(([^,]+),\s*([^,]+),/g)].map((match) => match[2]!.trim());
	// message.text is the conversation's line (bug 718): the owner's messages reach omo only through it, and these are its entries.
	expect(prompts.sort()).toEqual(["CONTINUE_PROMPT", "body", "body", "body", "message", "message.text"]);
	// Bug 988: the gateway's own words to go on after a cut answer. One fixed text, into which nobody's words can get.
	expect(hub.match(/\bCONTINUE_PROMPT\s*=/g)).toHaveLength(1);
	expect(hub).toMatch(/^const CONTINUE_PROMPT =\n\t"[^"\\\n]*";$/m);
	const line = [...hub.matchAll(/this\.enterLine\(([^,]+),\s*\{ text: ([^,]+),/g)].map((match) => match[2]!.trim());
	expect(line.sort()).toEqual(["data.text", "input.text", "prompt.text", "prompt.text"]);
	expect(hub.match(/this\.enterLine\(/g)).toHaveLength(line.length);
	expect(hub.match(/this\.lineMessages\.set\(/g)).toHaveLength(1);
	// The three body entries are the collaboration inputs of dispatchCollaboration (292: a peer request/reply, an artifact read
	// continuation and, since todo 23, an owner-answered stage continuation). They are not owner messages, so they never hold for the
	// owner: inside prompt() an authored input runs the same message guard on the whole body before the bind and the omo prompt command,
	// and a finding refuses the input.
	expect(hub).toMatch(/checkCollaborationText\(text: string\): void \{\n[^\n]*\n\t\tif \(this\.options\.guard\?\.check\(\[text\]\)\) throw new CollaborationStoreError\("collaboration_security_review_required"\);/);
	const authored = hub.slice(hub.indexOf("\t\t\tif (authored) {\n"));
	expect(authored).toMatch(/^\t\t\tif \(authored\) \{\n[^\n]*\n[^\n]*\n\t\t\t\tthis\.checkCollaborationText\(body\);/);
	expect(authored.indexOf("this.checkCollaborationText(body);")).toBeLessThan(authored.indexOf('command<{ disposition?: string }>("prompt", params)'));
	// The second prompt.text is the document send path (plan C-section line 186, task 6 line 419): it holds on inspected findings.
	expect(hub).toMatch(/if \(plan\.findings\) \{\n\t\t\tthis\.options\.guard\?\.hold\(convId, "message", \[\.\.\.plan\.findings\], send, plan\.body, context\);\n\t\t\tinput\.onReceipt\?\.\(\{ state: "held" \}\);\n\t\t\treturn;\n\t\t\}\n\t\tawait send\(\)/);
	expect(hub).toMatch(/const found = checked \? null : this\.options\.guard\?\.check\(\[prompt\.text\]\);\n\t\tif \(found\) \{[\s\S]{0,300}return;\n\t\t\}\n\t\tawait send\(\)/);
	const decisions = src("decisions.ts");
	expect(decisions).toMatch(/const request = parseDecisionAnswer\(input\);\n\t\tif \(!checked\) \{[\s\S]{0,300}this\.options\.guard\?\.holdOrPass\(owner, "answer", answerTexts\(request\)/);
	const main = src("main.ts");
	expect(main).toContain("guard: messageGuard,");
	expect(main).toContain("guard: messageGuard });");
});

test("a decision answer with a finding is held before the store; the 422 body carries the held entry for the user screen", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-security-decision-"));
	const store = new Store(dir);
	try {
		const guard = new check.MessageGuard(new check.SecurityChecker(RULES, ALLOW), null);
		const ports = { liveBinding: () => undefined, sendLive: () => false, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {} };
		const service = new DecisionService(store, ports, () => {}, { guard });
		const body = (text: string) => ({ expectedRevision: 1, submissionId: crypto.randomUUID(), mode: "answer", response: { answers: { q: { selected: [], text } }, comment: "ok" } });
		expect(() => service.answer("missing", body(SAMPLES.github))).toThrow(check.SecurityCheckError);
		expect(() => service.answer("missing", body("plain"))).toThrow("decision_not_found");
		const res = await service.handleHttp(new Request("http://x/api/decisions/missing/answer", { method: "POST", body: JSON.stringify(body(SAMPLES.ip)) }));
		expect(res.status).toBe(422);
		const json = await res.json() as { error: string; held: check.HeldMessage; message: string };
		expect(json.error).toBe("security_check_blocked");
		expect(json.held.occurrences.map((o) => [o.kind, o.value])).toEqual([["internal-address", SAMPLES.ip]]);
		expect(json.message).not.toContain(SAMPLES.ip);
		expect(guard.list()).toHaveLength(2);
		service.stop();
	} finally {
		store.close?.();
		rmSync(dir, { recursive: true, force: true });
	}
});
