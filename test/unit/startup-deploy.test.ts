import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function startup(deployExit: number) {
	const root = mkdtempSync(join(tmpdir(), "zgw-startup-deploy-"));
	try {
		const bin = join(root, "bin");
		const trace = join(root, "calls");
		mkdirSync(bin);
		writeFileSync(trace, "");
		const source = new URL("../../start.sh", import.meta.url);
		writeFileSync(join(root, "start.sh"), readFileSync(source));
		chmodSync(join(root, "start.sh"), statSync(source).mode);
		mkdirSync(join(root, "host", "omo-bridge"), { recursive: true });
		writeFileSync(join(root, "host", "omo-bridge", "source-hash.sh"),
			readFileSync(new URL("../../host/omo-bridge/source-hash.sh", import.meta.url)));
		mkdirSync(join(root, "host", "voice"), { recursive: true });
		writeFileSync(join(root, "host", "voice", "lib.sh"), readFileSync(new URL("../../host/voice/lib.sh", import.meta.url)));
		const scripts = {
			[ join(bin, "lsof") ]: "#!/bin/sh\nexit 0\n",
			[ join(bin, "docker") ]: '#!/bin/sh\nprintf "docker:%s\\n" "$*" >> "$STARTUP_TRACE"\n[ "$1" = info ]\n',
			[ join(bin, "curl") ]: '#!/bin/sh\nprintf \'{"ok":true,"omo":"ready"}\\n\'\n',
			[ join(root, "deploy.sh") ]: '#!/bin/sh\nprintf "deploy\\n" >> "$STARTUP_TRACE"\nexit "$DEPLOY_EXIT"\n',
		};
		for (const [path, source] of Object.entries(scripts)) {
			writeFileSync(path, source);
			chmodSync(path, 0o700);
		}
		const result = Bun.spawnSync([join(root, "start.sh")], {
			cwd: root,
			env: {
				PATH: `${bin}:/usr/bin:/bin`,
				HOME: join(root, "home"),
				ZGW_HOME: join(root, "gateway"),
				STARTUP_TRACE: trace,
				DEPLOY_EXIT: String(deployExit),
			},
			timeout: 5_000,
		});
		return { exitCode: result.exitCode, calls: readFileSync(trace, "utf8").trim().split("\n") };
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

test("service startup uses the deployment gate rather than direct compose mutation", () => {
	const result = startup(0);
	expect(result.exitCode).toBe(0);
	expect(result.calls).toEqual(["docker:info", "deploy"]);
});

test("service startup propagates a failed deployment gate", () => {
	const result = startup(23);
	expect(result.exitCode).toBe(23);
	expect(result.calls).toEqual(["docker:info", "deploy"]);
});
