// Temporary (work 322b775f, used again by work bebc63b9). Runs in the Linux machine and acts as the app: one request per start, read from stdin as JSON. With `pin` it
// speaks https and, like the app, sends nothing before the certificate has the fingerprint of the QR code.
import { createHash, X509Certificate } from "node:crypto";
import { connect as plain } from "node:net";
import { connect as encrypted, type TLSSocket } from "node:tls";

interface Ask { host: string; port: number; pin?: string; method: string; path: string; headers?: Record<string, string>; body?: object }
const ask = JSON.parse(await Bun.stdin.text()) as Ask;

const answer = await new Promise<object>((resolve) => {
	let text = "";
	const parsed = () => {
		const [head, ...rest] = text.split("\r\n\r\n");
		let body: unknown = null;
		try { body = JSON.parse(rest.join("\r\n\r\n")); } catch { /* A page or nothing: the status is enough. */ }
		return { result: `HTTP ${/^HTTP\/\S+ (\d+)/.exec(head!)?.[1] ?? "?"}`, body };
	};
	const target = { host: ask.host, port: ask.port };
	// The certificate is this computer's own, so no authority vouches for it; the fingerprint below decides, as in the app.
	const socket = ask.pin === undefined ? plain(target) : encrypted({ ...target, rejectUnauthorized: false });
	const end = (value: object) => { socket.destroy(); resolve(value); };
	socket.once(ask.pin === undefined ? "connect" : "secureConnect", () => {
		if (ask.pin !== undefined) {
			const key = new X509Certificate((socket as TLSSocket).getPeerCertificate().raw).publicKey.export({ type: "spki", format: "der" });
			if (createHash("sha256").update(key).digest("base64url") !== ask.pin) return end({ result: "another computer" });
		}
		const body = ask.body === undefined ? "" : JSON.stringify(ask.body);
		socket.write([`${ask.method} ${ask.path} HTTP/1.1`, `Host: ${ask.host}:${ask.port}`, "User-Agent: zigmini-android/check", "Connection: close",
			...Object.entries(ask.headers ?? {}).map(([name, value]) => `${name}: ${value}`), ...(body === "" ? [] : ["Content-Type: application/json", `Content-Length: ${body.length}`]), "", body].join("\r\n"));
	});
	socket.on("data", (data) => { text += String(data); });
	socket.once("close", () => end(text === "" ? { result: "blocked" } : parsed()));
	socket.once("error", (error) => end({ result: "blocked", detail: (error as NodeJS.ErrnoException).code }));
	setTimeout(() => end(text === "" ? { result: "blocked", detail: "no answer" } : parsed()), 5_000);
});
console.log(JSON.stringify(answer));
process.exit(0);
