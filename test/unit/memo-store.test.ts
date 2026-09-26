import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/store.ts";

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function open(dir?: string): { store: Store; dir: string } {
	const d = dir ?? mkdtempSync(join(tmpdir(), "zgw-memo-"));
	if (!dir) dirs.push(d);
	return { store: new Store(d), dir: d };
}

test("a fresh store has an empty memo", () => {
	expect(open().store.getMemo()).toEqual({ text: "", width: null, height: null, updatedAt: null });
});

test("text and size are saved independently and survive reopening the database", () => {
	const { store, dir } = open();
	store.setMemo({ text: "쪽지 내용" });
	store.setMemo({ width: 306, height: 280 });
	store.close();
	const reopened = open(dir).store.getMemo();
	expect(reopened).toMatchObject({ text: "쪽지 내용", width: 306, height: 280 });
	expect(typeof reopened.updatedAt).toBe("string");
});
