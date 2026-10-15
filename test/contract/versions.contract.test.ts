import { expect, test } from "bun:test";
import compat from "../../src/engine/compat.json";
import { installedVersions } from "./harness.ts";

test("installed omo and senpi match the verified versions in compat.json", () => {
	const installed = installedVersions();
	const hint = `installed omo ${installed.omo} / senpi ${installed.senpi}, verified omo ${compat.omo} / senpi ${compat.senpi}: run the contract suite and update src/engine/compat.json`;
	expect({ omo: installed.omo, senpi: installed.senpi }, hint).toEqual({ omo: compat.omo, senpi: compat.senpi });
});
