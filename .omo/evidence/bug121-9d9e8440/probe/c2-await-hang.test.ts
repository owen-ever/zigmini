import { test } from "bun:test";
test("await that never settles, per-test timeout 2000 ms", async () => { await new Promise(() => {}); }, 2000);
