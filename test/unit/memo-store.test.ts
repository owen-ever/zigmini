import { afterEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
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
	const { store } = open();
	expect(store.getMemo()).toEqual({ text: "", width: null, height: null, images: [], updatedAt: null });
	store.close();
});

test("an existing memo without an images column loads with an empty image list", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-memo-old-"));
	dirs.push(dir);
	const db = new Database(join(dir, "gateway.sqlite"), { create: true });
	db.exec(`
		CREATE TABLE memo (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			text TEXT NOT NULL,
			width INTEGER,
			height INTEGER,
			updated_at TEXT NOT NULL
		);
		INSERT INTO memo (id, text, width, height, updated_at)
		VALUES (1, 'saved before images', 320, 240, '2026-10-01T00:00:00.000Z');
	`);
	db.close();

	const store = new Store(dir);
	expect(store.getMemo()).toEqual({
		text: "saved before images",
		width: 320,
		height: 240,
		images: [],
		updatedAt: "2026-10-01T00:00:00.000Z",
	});
	store.close();
});

test("text, layout, and images update independently and survive reopening", () => {
	const { store, dir } = open();
	store.setMemo({ text: "쪽지 내용" });
	store.setMemo({ images: ["up-first.png", "up-second.webp"] });
	store.setMemo({ width: 306, height: 280 });
	store.close();
	const reopenedStore = open(dir).store;
	const reopened = reopenedStore.getMemo();
	expect(reopened).toMatchObject({
		text: "쪽지 내용",
		width: 306,
		height: 280,
		images: ["up-first.png", "up-second.webp"],
	});
	expect(typeof reopened.updatedAt).toBe("string");
	reopenedStore.setMemo({ images: [] });
	expect(reopenedStore.getMemo()).toMatchObject({ text: "쪽지 내용", width: 306, height: 280, images: [] });
	reopenedStore.close();
});
