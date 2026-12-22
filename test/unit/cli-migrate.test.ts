import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as migrate from "../../src/cli/migrate.ts";
import * as install from "../../src/voice/install.ts";
import { GUARDS, legacyFixture, treeHash } from "./cli-migrate.guards.ts";

const modules = { migrate, install };
const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

test("the real compose.yaml keeps its non-container values in config.env", () => {
	const compose = migrate.composeEnvironment(readFileSync(join(ROOT, "compose.yaml"), "utf8"));
	const paths = migrate.targetPaths({ HOME: "/u", ZIGMINI_HOME: "/n" }, () => false);
	const values = Object.fromEntries(Object.entries(compose).map(([key, raw]) => [key, migrate.hostValue(migrate.interpolate(raw, { HOME: "/u" }), "/u/.zigmini-gateway", paths)]));
	expect(values.ZGW_TTS_MODEL).toBe("Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit");
	expect(values.ZGW_TTS_VOICE).toBe("sohee");
	expect(values.ZGW_OMO_PERMISSION_PRESET).toBe("full-access");
	expect(values.ZGW_OMO_SESSION_DIR).toBe("/u/.zigmini-gateway/omo-agent/sessions");
	expect(values.ZGW_OMO_TOKEN_FILE).toBe("/n/secrets/omo-ws-token");
	expect(Object.values(values).some((value) => value.includes("host.docker.internal") || value === "/data" || value.startsWith("/run/secrets"))).toBe(false);
});

test("zigmini migrate with a bad option exits 2 through the real CLI entry", () => {
	const out = Bun.spawnSync([process.execPath, join(ROOT, "src/cli/main.ts"), "migrate-run", "--access", "wifi"], { stdout: "pipe", stderr: "pipe" });
	expect(out.exitCode).toBe(2);
	expect(out.stderr.toString()).toContain("--access");
});

test("zigmini migrate --dry-run through the real CLI entry prints the plan and leaves both homes unchanged", () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-cli-migrate-cli-"));
	try {
		const { user, from, checkout } = legacyFixture(root);
		const home = join(root, "new-home");
		const before = treeHash(from);
		const out = Bun.spawnSync([process.execPath, join(ROOT, "src/cli/main.ts"), "migrate", "--from", from, "--checkout", checkout, "--dry-run"], {
			stdout: "pipe", stderr: "pipe",
			env: { PATH: process.env.PATH ?? "", HOME: user, ZIGMINI_HOME: home, ZGW_HOME: from, ZGW_PORT: "18600", ZGW_LAN_PORT: "18601", ZGW_OMO_PORT: "18602", ZGW_HEAVY_SLOTS: "off" },
		});
		expect(out.exitCode).toBe(0);
		const text = out.stdout.toString();
		expect(text).toContain(`이전 계획 (${from} → ${home}`);
		expect(text).toContain(migrate.CONSENT_MESSAGE);
		expect(treeHash(from)).toBe(before);
		expect(existsSync(home)).toBe(false);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
