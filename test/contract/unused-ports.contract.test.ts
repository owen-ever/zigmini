import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { readAppIdentity, trustOnly } from "../../src/app-tls.ts";
import type { AccessChoice } from "../../src/cli/access.ts";
import { localRequest } from "../../src/local-request.ts";
import { startHeldGateway } from "./held-firewall.harness.ts";

// Bug 825: which port of the Windows firewall rule a real gateway calls unused, while a phone waits to be allowed, is registered and is removed.
test("a real gateway keeps the encrypted port of a phone that waits or is registered out of the notice, and names it once the phone is gone", async () => {
	const choose = (home: string, choice: AccessChoice, url: string) => { writeFileSync(join(home, "access.json"), JSON.stringify({ choice, url })); };
	const held = await startHeldGateway({ seed: (root) => { choose(root, "lan", "http://127.0.0.1:8701"); } });
	const { web, app, home, ports: { plain, encrypted } } = held;
	const signal = () => AbortSignal.timeout(20_000);
	const get = async (path: string) => await (await fetch(`${web}${path}`, { signal: signal() })).json();
	const post = (path: string) => localRequest(`${web}${path}`, { method: "POST", signal: signal() });
	/** The ports that the page calls unused, and whether `zigmini doctor` hears that a phone needs the encrypted one. */
	const told = async () => [((await get("/api/access")) as { unusedPorts?: { ports: number[] } }).unusedPorts?.ports, ((await get("/api/doctor")) as { devices: { encrypted: boolean } }).devices.encrypted];
	try {
		// The firewall is on for private networks, and zigmini's rule names both ports.
		held.release(`2 3 ${plain},${encrypted}\r\n`);
		await held.gateway.ready;
		expect(await told()).toEqual([[plain], false]);

		const { token } = await (await post("/api/enroll/tokens")).json() as { token: string };
		const tls = trustOnly(readAppIdentity(join(home, "secrets"))!), agent = { "user-agent": "zigmini-android/unused-ports-contract" };
		const asked = await fetch(`${app}/api/enroll/exchange`, { tls, method: "POST", headers: agent, body: JSON.stringify({ token, deviceName: "Contract phone", model: "Contract" }), signal: signal() });
		expect(asked.status).toBe(202);
		const { claim } = await asked.json() as { claim: string };
		choose(home, "domain", "https://gw.example.com");
		expect(await told()).toEqual([undefined, true]);

		const [waiting] = await get("/api/devices") as { id: string; status: string }[];
		expect(waiting!.status).toBe("pending");
		expect((await post(`/api/devices/${waiting!.id}/approve`)).status).toBe(200);
		expect(await told()).toEqual([undefined, true]);

		// The phone collects its key, and only then it is registered.
		expect((await fetch(`${app}/api/enroll/request`, { tls, headers: { ...agent, authorization: `Bearer ${claim}` }, signal: signal() })).status).toBe(200);
		expect(await told()).toEqual([undefined, true]);
		const [phone] = await get("/api/devices") as { id: string; status: string }[];
		expect(phone!.status).toBe("approved");
		expect((await localRequest(`${web}/api/devices/${phone!.id}`, { method: "DELETE", signal: signal() })).status).toBe(200);
		expect(await told()).toEqual([[encrypted], false]);
	} finally {
		await held.stop();
	}
}, 60_000);
