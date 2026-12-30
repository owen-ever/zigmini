import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyUpdate, createInbox, decisionById, isUnresolved } from "../../web/decisions.js";
import { GUARDS, load } from "./logo-state-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Work 129dc19a: the guard cases of web/logo-state.js on the shipped file, then what the page tells it.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

test("a question answered on another device tells the logo once; a new, a changed and a cancelled question tell nothing", () => {
	const told: unknown[] = [], noop = () => {};
	const { onDecisionUpdated } = appFunctions<{ onDecisionUpdated: (data: unknown) => void }>(readFileSync(join(ROOT, "web/app.js"), "utf8"), ["onDecisionUpdated"], {
		inbox: { state: createInbox(), reviewed: new Map(), notes: new Map() }, applyUpdate, decisionById, isUnresolved, tellLogo: (news: unknown) => { told.push(news); }, endSocketSubmit: () => false,
		renderInboxBadge: noop, renderInboxItem: noop, renderInboxList: noop, syncCard: noop, setCardBusy: noop, originalActionId: noop, securityInbox: null,
	});
	const update = (id: string, revision: number, status: string, answer: unknown = null) => { onDecisionUpdated({ decision: { id, revision, status, answer } }); };
	update("a", 1, "pending");
	update("a", 2, "pending");
	update("b", 1, "pending");
	update("b", 2, "closed");
	expect(told).toEqual([]);
	update("a", 3, "submitted", { value: "yes" });
	update("a", 4, "delivered", { value: "yes" });
	expect(told).toEqual([{ answered: true }]);
});
