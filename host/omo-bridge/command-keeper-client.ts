import { KEEPER, KeeperClient } from "../../src/keeper/client.ts";

/** Bug 704: gives the engine its command keeper. The bridge names the folder; an engine without it runs its commands itself, as before. */
export default function commandKeeper(): void {
	const dir = process.env.ZGW_KEEPER_DIR;
	if (dir) (globalThis as Record<symbol, unknown>)[KEEPER] ??= new KeeperClient(dir);
}
