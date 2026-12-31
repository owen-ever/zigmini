import { expect, test } from "bun:test";
import { join } from "node:path";
import { loadMemo } from "../fixtures/memo-page.ts";
import { EXPECTED, lateRead } from "./memo-late-read.harness.ts";

test("words written in the memo stay when the answer of the read comes after their save, and another device's still show", async () => {
	expect(await lateRead(await loadMemo(join(import.meta.dir, "../..")))).toEqual(EXPECTED);
}, 60_000);
