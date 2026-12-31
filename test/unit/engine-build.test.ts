import { expect, test } from "bun:test";
import * as artifact from "../../src/engine/artifact.ts";
import * as build from "../../host/omo-check/source/build.ts";
import inputs from "../../host/omo-check/source/inputs.json";
import series from "../../host/omo-check/source/series.json";
import { GUARDS } from "./engine-build.guards.ts";

for (const guard of GUARDS) test(`engine build: ${guard.name}`, async () => guard.run({ artifact, build }), 30_000);

test("engine build: the downloads belong to the release of the patch series and are pinned by sha256", () => {
	expect({ omo: inputs.omo, senpi: inputs.senpi }).toEqual({ omo: series.omo, senpi: series.senpi });
	const { senpi, pty, keychain } = inputs.downloads;
	for (const download of [senpi, pty]) expect(download.url).toEndWith(`-${series.senpi}.tgz`);
	expect(keychain.url).toContain(`/download/${series.sources.omo.tag}/`);
	for (const download of Object.values(inputs.downloads)) expect(download.sha256).toMatch(/^[a-f0-9]{64}$/);
});
