import { expect } from "bun:test";

export type BootstrapCheck = (omoVersion: string) => boolean;

const CASES: readonly [string, boolean][] = [
	["5.1.19", true], ["5.1.29", true], ["5.1.30", false], ["5.1.31", false], ["5.1.30-zgw", false],
	["5.1.19-zgw", true], ["5.0.9", true], ["5.2.0", false], ["4.9.99", true], ["6.0.0", false],
];

export const GUARDS: readonly { name: string; run: (check: BootstrapCheck) => void }[] = [
	{ name: "startup bootstrap only before OMO 5.1.30", run: (check) => {
		for (const [version, expected] of CASES) expect([version, check(version)]).toEqual([version, expected]);
	} },
];
