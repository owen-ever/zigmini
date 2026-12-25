import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, statSync } from "node:fs";
const dir = mkdtempSync("/tmp/zgw-9452e8b1-index-"); const file = dir + "/events.sqlite";
try {
  const db = new Database(file, { create: true }); db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL, ts TEXT NOT NULL)");
  const add = db.query("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, ?)"); const pad = "x".repeat(700);
  for (const rows of [250_000, 1_000_000]) {
    db.exec("DROP INDEX IF EXISTS decision_sent");
    const have = (db.query("SELECT count(*) AS n FROM events").get() as { n: number }).n;
    db.transaction(() => { for (let i = have; i < rows; i++) { const kind = i % 100; add.run("main", kind === 0 ? "decision.operation" : kind === 1 ? "decision.rebound" : "message.delta", JSON.stringify({ decisionId: "d" + (i % 5000), text: pad }), "2026-12-25T00:00:00.000Z"); } })();
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const started = performance.now();
    db.exec("CREATE INDEX IF NOT EXISTS decision_sent ON events(json_extract(data, '$.decisionId'), seq) WHERE type IN ('decision.operation','decision.rebound')");
    const first = Math.round(performance.now() - started); const again = performance.now();
    db.exec("CREATE INDEX IF NOT EXISTS decision_sent ON events(json_extract(data, '$.decisionId'), seq) WHERE type IN ('decision.operation','decision.rebound')");
    console.log("INDEX_TIME rows=" + rows + " file_mb=" + Math.round(statSync(file).size / 1e6) + " first_ms=" + first + " next_open_ms=" + (performance.now() - again).toFixed(2));
  }
  db.close();
} finally { rmSync(dir, { recursive: true, force: true }); }
