import { test } from "bun:test";
// same shape as the deleted-statement mutant of openWaiting: empty try, await only in catch
async function openWaiting() { for (;;) { try { } catch (error) { await Bun.sleep(1); } } }
test("sync spin inside an async test, per-test timeout 2000 ms", async () => { await Promise.resolve(); await openWaiting(); }, 2000);
