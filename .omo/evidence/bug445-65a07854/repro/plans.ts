import { Database } from "bun:sqlite";
const [db, list] = process.argv.slice(2);
const d = new Database(db!, { readonly: true });
const found = JSON.parse(await Bun.file(list!).text()) as { f: string; line: number; sql: string }[];
for (const q of found) {
	const n = (q.sql.match(/\?/g) ?? []).length;
	let plan: string;
	try { plan = (d.query(`EXPLAIN QUERY PLAN ${q.sql}`).all(...Array(n).fill("x")) as { detail: string }[]).map((p) => p.detail).join(" | "); }
	catch (error) { plan = `ERR ${(error as Error).message}`; }
	const full = /SCAN (events|\w+ e\b|e\b|r\b|s\b|message\b)|SCAN events|USING INTEGER PRIMARY KEY \(rowid>/.test(plan);
	console.log(`${full ? "FULL" : "ok  "} ${q.f}:${q.line} :: ${plan.slice(0, 140)} :: ${q.sql.replace(/\s+/g, " ").slice(0, 120)}`);
}
