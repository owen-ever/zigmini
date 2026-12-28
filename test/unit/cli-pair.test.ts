import { expect, test } from "bun:test";
import { join } from "node:path";
import * as pair from "../../src/cli/pair.ts";
import { HELP } from "../../src/cli/main.ts";
import qrcode from "../../web/vendor/qrcode.js";
import { ansiQrToRgba, decodeAnsiQr } from "../fixtures/qr-decode.ts";
import { GUARDS, PAYLOAD } from "./cli-pair.guards.ts";

// Plan Todo 15: `zigmini pair` and the setup QR step. The decisions run through the guards; the CLI entry runs for real
// against a port nothing listens on.

const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) test(`cli-pair guard: ${guard.name}`, () => guard.run(pair));

test("the terminal QR scans: its block characters rasterized with a 4-module quiet zone decode with jsqr back to the payload", () => {
	const drawing = pair.qrAnsi(qrcode, PAYLOAD);
	expect(decodeAnsiQr(drawing)).toBe(PAYLOAD);
	const qr = qrcode(0, "M");
	qr.addData(PAYLOAD);
	qr.make();
	const modules = qr.getModuleCount() + 2 * pair.QR_MARGIN;
	const bitmap = ansiQrToRgba(drawing, 1);
	expect([bitmap.width, bitmap.height]).toEqual([modules, Math.ceil(modules / 2) * 2]);
	expect(decodeAnsiQr(pair.enrollmentText(qrcode, { payload: PAYLOAD, expiresAt: Date.now() + 600_000, url: "http://192.0.2.10:18301", enrollmentId: "0" }, Date.now()))).toBe(PAYLOAD);
});

test("zigmini pair is in the help and, with no gateway on the web port, exits 1 with the connection hint through the real CLI entry", () => {
	expect(HELP).toContain("\n  pair ");
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const closedPort = probe.port!;
	probe.stop(true);
	const out = Bun.spawnSync([process.execPath, join(ROOT, "src/cli/main.ts"), "pair"], {
		stdout: "pipe", stderr: "pipe",
		env: { ...process.env, LC_ALL: "ko_KR.UTF-8", HOME: "/nonexistent-qa-home", ZIGMINI_HOME: "/nonexistent-qa", ZGW_PORT: String(closedPort), ZGW_HEAVY_SLOTS: "off" },
	});
	expect(out.exitCode).toBe(1);
	expect(out.stderr.toString()).toBe("폰 등록 QR을 만들지 못했습니다: 게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.\n");
	expect(out.stdout.toString()).toBe("");
	const apk = Bun.spawnSync([process.execPath, join(ROOT, "src/cli/main.ts"), "pair", "--apk"], {
		stdout: "pipe", stderr: "pipe",
		env: { ...process.env, LC_ALL: "ko_KR.UTF-8", HOME: "/nonexistent-qa-home", ZIGMINI_HOME: "/nonexistent-qa", ZGW_PORT: String(closedPort), ZGW_HEAVY_SLOTS: "off" },
	});
	expect([apk.exitCode, apk.stdout.toString()]).toEqual([1, ""]);
	expect(apk.stderr.toString()).toBe("앱 내려받기 QR을 만들지 못했습니다: 게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.\n");
	const extra = Bun.spawnSync([process.execPath, join(ROOT, "src/cli/main.ts"), "pair", "--bogus"], {
		stdout: "pipe", stderr: "pipe", env: { ...process.env, HOME: "/nonexistent-qa-home", ZIGMINI_HOME: "/nonexistent-qa", ZGW_HEAVY_SLOTS: "off" },
	});
	expect(extra.exitCode).toBe(2);
	expect(extra.stderr.toString()).toStartWith("잘못된 인자: pair --bogus");
});
