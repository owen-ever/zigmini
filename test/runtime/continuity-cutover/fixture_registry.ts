import { realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { ActualFixtureError } from "./actual_process.ts";

type Registration = {
	readonly root: string;
	readonly marker: string;
	readonly labels: Set<string>;
};
const fixtures = new Map<string, Registration>();

export function registerFixture(root: string, marker: string): void {
	if (root !== marker || root !== realpathSync(root) ||
		dirname(root) !== realpathSync("/tmp") ||
		!basename(root).startsWith("zgw-actual-launchd-") || fixtures.has(marker)) {
		throw new ActualFixtureError("invalid or duplicate isolated fixture registration");
	}
	fixtures.set(marker, { root, marker, labels: new Set() });
}

export function registerJob(marker: string, label: string): void {
	const fixture = fixtures.get(marker);
	if (!fixture || !/^com\.zigmini\.continuity-fixture-[a-zA-Z0-9._-]+$/.test(label)) {
		throw new ActualFixtureError("unregistered fixture or invalid fixture job label");
	}
	fixture.labels.add(label);
}

export function registeredFixtures(): readonly {
	readonly root: string;
	readonly marker: string;
	readonly labels: readonly string[];
}[] {
	return [...fixtures.values()].map((fixture) => ({
		root: fixture.root, marker: fixture.marker, labels: [...fixture.labels],
	}));
}
