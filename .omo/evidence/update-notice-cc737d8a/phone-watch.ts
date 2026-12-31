// Follows the isolated update like the phone does: a socket with the app's back-off (1 s doubling to 15 s, reset by an open), and
// GET /api/update/state after each open. "stays" keeps reconnecting; "away" leaves at the restart step and is back 3 s after the result.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os"; import { join } from "node:path";
const [out, stop] = process.argv.slice(2) as [string, string];
const BASE = "127.0.0.1:18640";
const qa = join(homedir(), ".zigmini/qa");
const stateFile = () => { const run = existsSync(qa) ? readdirSync(qa).find((n) => n.startsWith("zigmini-qa-32-")) : undefined; return run ? join(qa, run, "home/.zigmini/update/state.json") : null; };
const recorded = () => { try { return JSON.parse(readFileSync(stateFile()!, "utf8")); } catch { return null; } };
type Row = { at: string; client: string; kind: "open" | "closed" | "frame" | "read"; type?: string; data?: unknown };
const rows: Row[] = [];
const add = (client: string, kind: Row["kind"], extra: Partial<Row> = {}) => { rows.push({ at: new Date().toISOString(), client, kind, ...extra }); writeFileSync(out, JSON.stringify(rows, null, 1)); };
function phone(client: string, leaves: boolean) {
  let retry = 1000, seen = false, gone: string | null = null;
  const connect = () => {
    const ws = new WebSocket(`ws://${BASE}/ws`);
    let opened = false;
    ws.onopen = async () => {
      opened = true; seen = true; retry = 1000; add(client, "open");
      ws.send(JSON.stringify({ type: "hello", data: { client: "qa", version: "0" } }));
      try { const res = await fetch(`http://${BASE}/api/update/state`); add(client, "read", { data: res.ok ? await res.json() : { http: res.status } }); } catch (e) { add(client, "read", { data: { error: String(e) } }); }
    };
    ws.onmessage = (m) => {
      const e = JSON.parse(String(m.data));
      if (e.type !== "update.progress" && e.type !== "update.result") return;
      add(client, "frame", { type: e.type, data: e.data });
      if (leaves && e.data.phase === "restart" && gone !== e.data.id) { gone = e.data.id; ws.close(); }
    };
    ws.onclose = () => {
      if (opened) add(client, "closed");
      if (existsSync(stop)) return;
      if (leaves && gone !== null && opened && recorded()?.result == null) {
        const wait = setInterval(() => { const s = recorded(); if ((s?.id === gone && s.result !== null) || existsSync(stop)) { clearInterval(wait); setTimeout(connect, 3000); } }, 200);
        return;
      }
      if (!seen) { setTimeout(connect, 300); return; } // before the isolated gateway exists
      const delay = retry; retry = Math.min(retry * 2, 15_000); setTimeout(connect, delay);
    };
    ws.onerror = () => {};
  };
  connect();
}
phone("stays", false); phone("away", true);
setInterval(() => { if (existsSync(stop)) { add("-", "closed"); process.exit(0); } }, 500);
