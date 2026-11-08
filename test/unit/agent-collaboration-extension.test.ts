import { expect, test } from "bun:test";
import * as extension from "../../host/omo-bridge/agent-collaboration.ts";
import { GUARDS } from "./agent-collaboration-extension.guards.ts";
import { mergeAgentDefinition, parseAgentDefinition, validateCollaborationTargets } from "../../src/agent/definition.ts";
import * as agentControl from "../../host/omo-bridge/agent-control.ts";
import { withAgent } from "../fixtures/agent-control.ts";

for (const guard of GUARDS) test(guard.name, () => guard.run(extension));

test("production agent initialization registers the three native file definitions", async () => {
	// Given/When: the actual agent extension initializes its file boundary.
	await withAgent(agentControl, async f => {
		// Then: file execution is owned by registered definitions, not just tool_call hooks.
		expect(["read", "write", "edit"].filter(name => f.api.tools.has(name))).toEqual(["read", "write", "edit"]);
	});
});

test("directed target defaults are empty and explicit IDs never become names", () => {
	// Given: a package-default definition.
	const agent = parseAgentDefinition("---\nname: A\ndescription: A\n---\n");
	// When: defaults are merged.
	const merged = mergeAgentDefinition(agent);
	// Then: no target is implicitly permitted.
	expect(merged.fields.collaboration).toEqual({ targets: [] });
	for (const target of ["Display Name", "aaaaaaaa", "bbbbbbbb"]) {
		const source = `---\nname: A\ndescription: A\ncollaboration: { targets: [${JSON.stringify(target)}] }\n---\n`;
		if (target === "Display Name") expect(() => parseAgentDefinition(source)).toThrow("distinct stable agent IDs");
		else expect(() => validateCollaborationTargets({ agentId: "aaaaaaaa", fields: parseAgentDefinition(source).fields, knownIds: new Set(["aaaaaaaa"]) })).toThrow("self or unknown agent");
	}
});
