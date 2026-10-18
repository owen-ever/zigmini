// usage: bun query.ts <snapshot copy> <new store.ts path> <legacy guards path>
import { Database } from "bun:sqlite";
import { dirname } from "node:path";
const [snapshot, storePath, guardsPath] = process.argv.slice(2) as [string, string, string];
const { LEGACY_QUERY } = await import(guardsPath);
const db = new Database(snapshot);
const counts = db.query("SELECT type, COUNT(*) n FROM events WHERE conv = 'main' AND type IN ('message.user','main.user.pending','main.user.dispatched') GROUP BY type").all();
const total = db.query("SELECT COUNT(*) n FROM events WHERE conv = 'main'").get();
console.log("main events", JSON.stringify(total), JSON.stringify(counts));
const time = (label: string, run: () => number[]) => {
	const ms: number[] = [];
	let seqs: number[] = [];
	for (let i = 0; i < 3; i++) { const t = performance.now(); seqs = run(); ms.push(Math.round((performance.now() - t) * 10) / 10); }
	console.log(label, "ms", JSON.stringify(ms), "rows", JSON.stringify(seqs));
	return seqs;
};
const legacy = time("legacy query", () => db.query<{ seq: number }, [string]>(LEGACY_QUERY).all("main").map((r) => r.seq));
db.close();
const { Store } = await import(storePath);
const store = new Store(dirname(snapshot));
const fresh = time("new pendingMainUsers", () => store.pendingMainUsers("main").map((e: { seq: number }) => e.seq));
store.close();
console.log("same result", JSON.stringify(legacy) === JSON.stringify(fresh));
