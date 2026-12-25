import type { DeviceStatus, Store } from "../../src/store.ts";

/** Gives a device a status an earlier version stored (denied, pending); this version only ever writes `approved`. */
export function storeDeviceStatus(store: Store, id: string, status: DeviceStatus): boolean {
	return store["db"].query("UPDATE devices SET status = ? WHERE id = ?").run(status, id).changes > 0;
}
