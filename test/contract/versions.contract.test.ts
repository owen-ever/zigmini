import { expect, test } from "bun:test";
import compat from "../../src/engine/compat.json";
import { installedVersions } from "./harness.ts";

test("installed omo and senpi match the verified versions in compat.json", () => {
	const installed = installedVersions();
	const hint = `installed omo ${installed.omo} / senpi ${installed.senpi}, verified omo ${compat.omo} / senpi ${compat.senpi}: run the contract suite and update src/engine/compat.json`;
	// An engine zigmini builds adds its own part to the upstream version (2026.12.23-4.zigmini.0.0.1-beta, or 2026.12.23-4.zgw.1 before it had a version).
	expect({ omo: installed.omo, senpi: installed.senpi.replace(/\.(?:zgw|zigmini)\..+$/, "") }, hint).toEqual({ omo: compat.omo, senpi: compat.senpi });
});
