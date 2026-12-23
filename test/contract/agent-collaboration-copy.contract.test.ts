import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { contentIdentity } from "../../src/agent/file-core.ts";
import { gapsRig, record } from "../fixtures/agent-collaboration-gaps-rig.ts";

// G19 (operator decision, 가): a result file an agent receives becomes one "Collaboration copy" in its knowledge files.
const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const evidence = (name: string, value: unknown, home: string) => console.log(`G19_EVIDENCE ${name} ${JSON.stringify(value).replaceAll(home, "<fixture>")}`);
const COPY_EVENTS = ["agent.collaboration.materializing", "agent.collaboration.materialized", "agent.collaboration.materialize_refused"];

test("G19-H an agent that receives a result with an ordinary file gets exactly one Collaboration copy in its knowledge, with its origin", async () => {
	const rig = await gapsRig("g19h");
	try {
		// Given: A may ask B, and B answers with one file from its outputs/.
		const b = rig.define("B", []), a = rig.define("A", [b]);
		const convA = rig.hub().createConversation("A", a);
		const convB = rig.hub().createConversation("B", b);
		const output = "PEER OUTPUT G19\n";
		const sourceA = join(rig.files.root, a, "knowledge", "source"), sourceB = join(rig.files.root, b, "knowledge", "source");
		const beforeB = readdirSync(sourceB).sort();
		await rig.script({
			"A:Q19G_START": [{ name: "zgw_agent_request", arguments: { agentId: b, kind: "question", text: "Send me your notes." } }],
			"B:request": [{ name: "write", arguments: { path: "outputs/peer.txt", content: output } },
				{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "Notes attached.", outputs: ["outputs/peer.txt"] } }],
		});
		await rig.connect();
		// When: the owner starts A once and A consumes B's reply.
		await rig.owner(convA.id, "Q19G_START");
		await rig.waitUntil("A consumed and settled B's reply", () => {
			const [row] = rig.store.listAgentRequests(convA.id).requests;
			return row?.state === "completed" && rig.store.agentActivations(row.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);
		});
		await rig.settle();
		expect(rig.errors).toEqual([]);
		// Then: A's knowledge/source holds exactly one new file with B's sealed bytes, and its one origin record names that file.
		const [request] = rig.store.listAgentRequests(convA.id).requests;
		const result = rig.store.agentResult(request!.resultId!)!;
		const artifact = result.manifest[0]!;
		expect([artifact.storageClass, artifact.sha256]).toEqual(["source_copy", sha(output)]);
		const files = readdirSync(sourceA);
		expect(files).toEqual([`${request!.id.slice(0, 8)}--peer.txt`]);
		const copyPath = join(sourceA, files[0]!);
		expect(readFileSync(copyPath, "utf8")).toBe(output);
		const records = rig.store.eventsAfter(convA.id, 0, -1).filter(e => e.type === "agent.collaboration.materialized");
		expect(records).toHaveLength(1);
		const data = records[0]!.data;
		if (!record(data)) throw new TypeError("g19_record_missing");
		expect([data.artifactId, data.requestId, data.path, data.sha256, data.origin]).toEqual([artifact.id, request!.id, `source/${files[0]}`, sha(output), "collaboration-copy"]);
		expect(data.fileIdentity).toBe(contentIdentity(lstatSync(copyPath, { bigint: true })));
		expect(rig.store.eventsAfter(convA.id, 0, -1).filter(e => e.type === "agent.collaboration.materialize_refused")).toHaveLength(0);
		// And: the sender's knowledge is unchanged; only the receiver gets a copy.
		expect(readdirSync(sourceB).sort()).toEqual(beforeB);
		expect(rig.store.eventsAfter(convB.id, 0, -1).filter(e => COPY_EVENTS.includes(e.type))).toHaveLength(0);
		evidence("G19-H", { requestId: request!.id, artifactId: artifact.id, copy: files[0], origin: data.origin, sha256: data.sha256 }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);

test("G19-F main receiving a result with a file gets no copy and writes no copy record (main unchanged)", async () => {
	const rig = await gapsRig("g19m");
	try {
		// Given: main asks A, and A answers with one file.
		const a = rig.define("A", []);
		rig.hub().createConversation("A", a);
		const sourceA = join(rig.files.root, a, "knowledge", "source");
		const beforeA = readdirSync(sourceA).sort();
		await rig.script({
			"main:Q19G_MAIN": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "question", text: "Send me the file." } }],
			"A:request": [{ name: "write", arguments: { path: "outputs/answer.txt", content: "MAIN ANSWER\n" } },
				{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "DONE", outputs: ["outputs/answer.txt"] } }],
		});
		await rig.connect();
		// When: main consumes A's reply.
		await rig.owner("main", "Q19G_MAIN");
		await rig.waitUntil("main consumed and settled A's reply", () => {
			const [row] = rig.store.listAgentRequests("main").requests;
			return row?.state === "completed" && rig.store.agentActivations(row.id).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);
		});
		await rig.settle();
		expect(rig.errors).toEqual([]);
		// Then: the result carries the file, but no conversation records a copy and A's knowledge is unchanged.
		const [request] = rig.store.listAgentRequests("main").requests;
		expect(rig.store.agentResult(request!.resultId!)!.manifest).toHaveLength(1);
		for (const conv of ["main", request!.targetConv]) expect(rig.store.eventsAfter(conv, 0, -1).filter(e => COPY_EVENTS.includes(e.type))).toHaveLength(0);
		expect(readdirSync(sourceA).sort()).toEqual(beforeA);
		evidence("G19-F-main", { requestId: request!.id, copies: 0 }, rig.h.home);
	} finally { await rig.stop(); }
}, 300000);
