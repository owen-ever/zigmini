import { startInboxServer, connectInboxSocket } from "../../../../test/fixtures/inbox-server.ts";
import { mkdirSync, writeFileSync } from "node:fs";

const output = process.argv[2] ?? ".omo/evidence/persona-sessions/F3-recheck/before";
mkdirSync(output, { recursive: true });
const server = await startInboxServer();
const socket = await connectInboxSocket(server.webUrl.replace(/^http/, "ws") + "/ws");
const redact = (value: unknown) => JSON.stringify(value, null, 2).replaceAll(process.env.HOME ?? "/nonexistent-home", "~");
try {
	socket.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "F3-recheck" } }));
	const created = await fetch(server.webUrl + "/api/personas", {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ source: "---\nname: Compact fixture\ndescription: Isolated compaction comparison\nmodel: { provider: fake, modelId: fake-1 }\n---\nPERSONA_COMPACT_ROLE\n" }),
	});
	if (!created.ok) throw new Error(`persona_create_${created.status}:${await created.text()}`);
	const persona = await created.json();
	const rows = [];
	for (const conv of ["main", persona.convId]) {
		if (typeof conv !== "string") throw new Error("conversation_missing");
		for (const text of process.argv[3] === "large"
			? ["Public compaction fixture context. ".repeat(3500), "Preserve the earlier context."]
			: ["Hello, preserve this compaction fixture context."]) {
			const final = socket.wait(event => event.conv === conv && event.type === "turn.completed", socket.events.length, 90_000);
			socket.socket.send(JSON.stringify({ type: "input.text", conv, data: { text } }));
			await final;
		}
		const compacted = socket.wait(event => event.conv === conv && event.type === "session.compaction" &&
			typeof event.data === "object" && event.data !== null && "status" in event.data &&
			["completed", "failed"].includes(String(event.data.status)), socket.events.length, 90_000);
		const mark = server.harness.fakeModelRequests().length;
		socket.socket.send(JSON.stringify({ type: "input.text", conv, data: { text: "/compact" } }));
		const result = await compacted;
		const requests = server.harness.fakeModelRequests().slice(mark);
		rows.push({ kind: conv === "main" ? "main" : "persona", result,
			requests: requests.map(request => ({
				...request, system: undefined, userMessages: undefined,
				systemBytes: request.system.length, personaRole: request.system.includes("PERSONA_COMPACT_ROLE"),
				summarySystem: request.system.includes("summar"), userCount: request.userMessages.length,
				lastUserTail: request.userMessages.at(-1)?.slice(-220),
			})) });
		console.log("COMPACT_COMPARE", redact(rows.at(-1)));
	}
	writeFileSync(output + "/comparison.json", redact(rows));
	writeFileSync(output + "/native.json", redact(server.rpcEvents.filter(event => event.type === "compaction_end")));
} finally {
	await socket.close();
	await server.stop();
	writeFileSync(output + "/gateway.log", redact(server.log().split("\n").filter(line => /compact|owned-cleanup|F3_PROBE|Error| at /i.test(line))));
	console.log("COMPACT_COMPARE_STOPPED");
}
