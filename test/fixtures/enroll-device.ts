import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** Enrolls one app device through the QR flow of a running test gateway and returns its credential `<id>.<secret>`. */
export async function enrollDevice(webUrl: string, appUrl: string, home: string, userAgent: string): Promise<{ id: string; credential: string }> {
	writeFileSync(join(home, "access.json"), JSON.stringify({ url: appUrl }));
	const minted = await fetch(`${webUrl}/api/enroll/tokens`, { method: "POST", signal: AbortSignal.timeout(10_000) });
	if (!minted.ok) throw new Error(`enroll_token:${minted.status}`);
	const { token } = await minted.json() as { token: string };
	const exchanged = await fetch(`${appUrl}/api/enroll/exchange`, {
		method: "POST",
		headers: { "user-agent": userAgent, "content-type": "application/json" },
		body: JSON.stringify({ token, deviceName: "Contract phone", model: "Contract" }),
		signal: AbortSignal.timeout(10_000),
	});
	if (!exchanged.ok) throw new Error(`enroll_exchange:${exchanged.status}`);
	const { deviceId, credential } = await exchanged.json() as { deviceId: string; credential: string };
	return { id: deviceId, credential };
}
