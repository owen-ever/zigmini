import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as build from "../../src/engine/build-id.ts";
import * as request from "../../src/update/request.ts";
import { buildPatched, manifestOf } from "../../src/engine/install.ts";
import { parseTarget, resolveTarget } from "../../src/update/target.ts";
import { installFixture } from "../fixtures/engine-install.ts";
import { GUARDS } from "./engine-revision.guards.ts";

for (const guard of GUARDS) test(`engine revision mutation watch: ${guard.name}`, () => guard.run({ build, request }));

test("revision two builds beside revision one and verifies its own cached hashes", () => {
	const f = installFixture();
	try {
		expect(buildPatched("1.0.0", f.omo, f.patches)).toBe("1.0.0-zgw");
		writeFileSync(f.manifestPath, JSON.stringify({ ...f.manifest, revision: 2 }));
		expect(buildPatched("1.0.0", f.omo, f.patches)).toBe("1.0.0-zgw.2");
		expect(buildPatched("1.0.0", f.omo, f.patches)).toBe("1.0.0-zgw.2");
		expect(readFileSync(join(f.candidate, f.file), "utf8")).toBe("new\n");
		expect(existsSync(join(f.omo, "1.0.0-zgw.2", f.file))).toBe(true);
		writeFileSync(f.manifestPath, JSON.stringify({ ...f.manifest, revision: 0 }));
		expect(() => manifestOf("1.0.0", f.patches)).toThrow("engine_revision_invalid");
	} finally { f.clean(); }
});

test("target reads revision from its own packaged manifest, including old packages", async () => {
	const pkg = JSON.stringify({ name: "zigmini", version: "1.0.1", zigmini: { permissionNotice: { version: 1, text: "fixture" } } });
	const compat = '{"omo":"5.1.30","threadSchema":7}';
	for (const [manifest, revision] of [[null, undefined], ["{}", 1], ['{"revision":1}', 1], ['{"revision":2}', 2]] as const) {
		const paths: string[] = [];
		const target = await resolveTarget("1.0.1", { env: { ZIGMINI_UPDATE_SOURCE: "/fixture.tgz" }, fetch,
			dir: "/unused", readEntry: (_file, path) => {
				paths.push(path);
				if (path === "package/package.json") return pkg;
				if (path === "package/src/engine/compat.json") return compat;
				if (path === "package/host/omo-check/patches/omo-5.1.30-gateway-port.manifest.json") return manifest;
				throw new Error(`unexpected_tar_entry:${path}`);
			},
		});
		expect(target.engine?.revision).toBe(revision);
		expect(paths).toContain("package/host/omo-check/patches/omo-5.1.30-gateway-port.manifest.json");
	}
	expect(() => parseTarget(pkg, compat, "fixture", '{"revision":0}')).toThrow("engine revision");
});
