import { expect, test } from "bun:test";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");

/** loadConfig().timeZone in a fresh process, so TZ and ZGW_TIMEZONE come only from `env` (bug 621). */
async function timeZoneWith(env: Record<string, string>): Promise<string> {
	const proc = Bun.spawn([process.execPath, "-e", 'console.log((await import("./src/config.ts")).loadConfig().timeZone)'], {
		cwd: ROOT, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: "/nonexistent-zigmini-home", ...env }, stdout: "pipe", stderr: "pipe",
	});
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	expect(err).toBe("");
	expect(code).toBe(0);
	return out.trim();
}

test("without ZGW_TIMEZONE the time zone is the Mac's system zone", async () => {
	expect(await timeZoneWith({ TZ: "America/New_York" })).toBe("America/New_York");
});

test("an empty ZGW_TIMEZONE also falls back to the system zone", async () => {
	expect(await timeZoneWith({ TZ: "America/New_York", ZGW_TIMEZONE: "" })).toBe("America/New_York");
});

test("ZGW_TIMEZONE wins over the system zone", async () => {
	expect(await timeZoneWith({ TZ: "America/New_York", ZGW_TIMEZONE: "Europe/Berlin" })).toBe("Europe/Berlin");
});
