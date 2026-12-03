import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Store } from "../../src/store.ts";
import { removeOwnedTemp } from "./owned-temp.ts";

// A source-copy control or mutant must use its own Store's initialized schema.
const initialDatabases = new WeakMap<typeof Store, Buffer>();

/** Open a real Store on a private copy of its initialized, untouched database. */
export function openIsolatedEmptyStore(Store: typeof import("../../src/store.ts").Store, data: string): Store {
	let image = initialDatabases.get(Store);
	if (image === undefined) {
		const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-store-template-")));
		try {
			const initial = new Store(join(home, "data"));
			const snapshot = join(home, "initial.sqlite");
			try {
				initial.snapshotTo(snapshot);
			} finally {
				initial.close();
			}
			image = readFileSync(snapshot);
			initialDatabases.set(Store, image);
		} finally {
			removeOwnedTemp(home);
		}
	}

	mkdirSync(data, { recursive: true, mode: 0o700 });
	writeFileSync(join(data, "gateway.sqlite"), image, { mode: 0o600, flag: "wx" });
	return new Store(data);
}
