// Bug 717, web side: the same breaks with a given web/app.js (for example the one of origin/dev) and with this tree's.
// usage: bun before-after.ts <file with the old app.js>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load, page } from "../../../../test/unit/outbox-web.guards.ts";

const root = join(import.meta.dir, "../../../..");
const now = await load("", root);
type Page = ReturnType<typeof page>;
const scenarios: Record<string, (p: Page) => Promise<void>> = {
	"cut before the gateway got it": async (p) => { p.socket.lost = true; p.type("text"); await p.cut(); await p.again(); },
	"stored, then the answer was cut": async (p) => { p.type("text"); await p.cut(); await p.again(); },
	"three texts, all cut": async (p) => { p.socket.lost = true; for (const text of ["one", "two", "three"]) p.type(text); await p.cut(); await p.again(); },
	"silent path, 15 s": async (p) => { p.socket.lost = true; p.type("text"); if ([...p.timers.values()].some((timer) => timer.ms === 15_000)) { p.fire(15_000); await p.cut(); await p.again(); } },
};
for (const [name, app] of [["before", readFileSync(process.argv[2]!, "utf8")], ["after", now.app]] as const) {
	for (const [scenario, run] of Object.entries(scenarios)) {
		const p = page({ ...now, app });
		p.app.connect();
		p.opened();
		await p.deliver();
		await run(p);
		console.log(JSON.stringify({ app: name, scenario, storedInGateway: p.gateway.texts, shown: p.rows(), composer: p.input.value }));
	}
}
