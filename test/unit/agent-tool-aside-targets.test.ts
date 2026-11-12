import { describe, expect, test } from "bun:test";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import * as targets from "../../src/agent/aside-targets.ts";
import * as routes from "../../src/agent/aside-target-routes.ts";
import { GUARDS, asideWorld, picker } from "./agent-tool-aside-targets.guards.ts";

const m = { store, decisions, tools, targets, routes };

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(m));

describe("294 D4: the web client's request shapes (web/decisions.js candidatesPath, designateRequest)", () => {
	test("the picker GET and the designate POST built by the web client reach a 200 and the card the allow button confirms", () => asideWorld(m, async (t) => {
		const web = await import("../../web/decisions.js") as unknown as { candidatesPath(d: { id: string }): string;
			designateRequest(d: { id: string; revision: number }, candidateId: string): { method: string; path: string; body: unknown };
			targetCandidates(body: unknown): { id: string; url: string; origin: string }[]; interpretDesignate(status: number, body: unknown): { kind: string } };
		const p = picker(m, t);
		const req = p.aside();
		const decision = t.store.getDecision(req.decisionId)!;
		const listed = await p.call("GET", web.candidatesPath(decision));
		expect(listed.status).toBe(200);
		const shown = web.targetCandidates(listed.body);
		expect(shown.map((entry) => entry.origin)).toEqual(["https://www.threads.com", "https://b.example"]);
		const request = web.designateRequest(decision, shown[0]!.id);
		const out = await p.call(request.method, request.path, request.body);
		expect(web.interpretDesignate(out.status, out.body).kind).toBe("accepted");
	}));
});
