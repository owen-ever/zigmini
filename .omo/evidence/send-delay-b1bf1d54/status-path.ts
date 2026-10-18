import { Store } from "/Users/janos/Developer/zigmini-gateway-wt/pending-query-b1bf1d54/src/store.ts";
const store = new Store("/tmp/zgw-measure-b1bf/snap2");
const t = (label: string, fn: () => unknown) => { const a = performance.now(); const r = fn(); console.log(label, Math.round(performance.now() - a), "ms", Array.isArray(r) ? "n=" + r.length : r); return r; };
const works = t("listWorks", () => (store as any).listWorks?.() ?? (store as any).allWorks?.()) as any[];
t("listWorkCommands for every work", () => { let n = 0; for (const w of works ?? []) n += store.listWorkCommands(w.id).length; return n; });
for (const c of store.listConversations()) t("unreportedWorkUpdates " + c.id, () => store.unreportedWorkUpdates(c.id));
t("listDecisions all pages", () => { let n = 0; let cursor: string | undefined; do { const p = store.listDecisions({ limit: 200, cursor }); n += p.decisions.length; cursor = p.nextCursor ?? undefined; } while (cursor); return n; });
t("mainTurn main", () => store.mainTurn("main") === null ? "null" : "turn");
store.close();
