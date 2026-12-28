import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "node:tls";
import * as tls from "../../src/app-tls.ts";
import * as ports from "../../src/phone-ports.ts";
import { GUARDS } from "./phone-ports.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`phone ports guard: ${guard.name}`, () => guard.run({ tls, ports }));

test("a client on this computer refuses another certificate, and the right certificate under another pin", async () => {
	const [one, two] = [1, 2].map(() => mkdtempSync(join(tmpdir(), "zgw-app-tls-trust-"))) as [string, string];
	const [own, other] = [tls.appIdentity(one), tls.appIdentity(two)];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key: own.key, cert: own.cert }, fetch: () => new Response("ok") });
	const ask = async (trusted: tls.AppIdentity) => (await fetch(`https://127.0.0.1:${server.port}`, { keepalive: false, tls: tls.trustOnly(trusted), signal: AbortSignal.timeout(5_000) })).text();
	try {
		expect(await ask(own)).toBe("ok");
		await expect(ask(other)).rejects.toThrow();
		await expect(ask({ ...own, pin: other.pin })).rejects.toThrow("another computer answered");
	} finally {
		await server.stop(true);
		for (const dir of [one, two]) rmSync(dir, { recursive: true, force: true });
	}
});

for (const version of ["TLSv1.2", "TLSv1.3"] as const) test(`a client that trusts only this certificate connects with ${version} and sees the pin`, async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-app-tls-serve-"));
	const identity = tls.appIdentity(dir);
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, tls: { key: identity.key, cert: identity.cert }, fetch: () => new Response("ok") });
	try {
		const seen = await new Promise<string>((resolve, reject) => {
			const socket = connect({ host: "127.0.0.1", port: server.port!, ca: [identity.cert], minVersion: version, maxVersion: version,
				// The certificate names no host; the pin is what says which computer this is.
				checkServerIdentity: (_host, peer) => tls.pinOf(peer.raw) === identity.pin ? undefined : new Error("another computer") }, () => {
				resolve(`${socket.authorized} ${socket.getProtocol()} ${tls.pinOf(socket.getPeerCertificate().raw)}`);
				socket.end();
			});
			socket.once("error", reject);
		});
		expect(seen).toBe(`true ${version} ${identity.pin}`);
	} finally {
		await server.stop(true);
		rmSync(dir, { recursive: true, force: true });
	}
});
