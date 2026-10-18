
import { Database } from "bun:sqlite";
const db = new Database(process.argv[2], { readonly: true });
const t = (label, q) => { const a = performance.now(); const r = db.query(q).all("main"); console.log(label, Math.round(performance.now() - a), "ms rows", r.length); };
t("scan pending only", "SELECT json_extract(data, '$.message_seq') s FROM events WHERE conv = ?1 AND type = 'main.user.pending'");
t("scan message.user only", "SELECT seq FROM events WHERE conv = ?1 AND type = 'message.user'");
t("count main rows", "SELECT COUNT(*) FROM events WHERE conv = ?1");
t("materialized alt", `WITH pend AS MATERIALIZED (SELECT json_extract(data, '$.message_seq') AS s FROM events WHERE conv = ?1 AND type = 'main.user.pending'),
 disp AS MATERIALIZED (SELECT json_extract(data, '$.message_seq') AS s FROM events WHERE conv = ?1 AND type = 'main.user.dispatched')
 SELECT m.* FROM events AS m WHERE m.conv = ?1 AND m.type = 'message.user' AND m.seq IN (SELECT s FROM pend) AND m.seq NOT IN (SELECT s FROM disp WHERE s IS NOT NULL) ORDER BY m.seq`);
for (const r of db.query("EXPLAIN QUERY PLAN SELECT message.* FROM events AS message JOIN events AS intent ON intent.conv = message.conv AND intent.type = 'main.user.pending' AND json_extract(intent.data, '$.message_seq') = message.seq WHERE message.conv = 'main' AND message.type = 'message.user' AND NOT EXISTS (SELECT 1 FROM events AS dispatched WHERE dispatched.conv = message.conv AND dispatched.type = 'main.user.dispatched' AND json_extract(dispatched.data, '$.message_seq') = message.seq) ORDER BY message.seq").all()) console.log("plan", r.detail);
const sz = db.query("SELECT AVG(LENGTH(data)) a, MAX(LENGTH(data)) m, SUM(LENGTH(data)) s FROM events WHERE conv='main'").get(); console.log("data bytes", JSON.stringify(sz));
