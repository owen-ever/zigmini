import { createConnection } from "node:net";
import { Q03BoundaryError } from "./live-q03-policy.ts";

/** Register the actual host socket peer before any process-identity query. */
export async function registerQ03PsHost(path: string, token: string): Promise<void> {
	if (!path || !/^[0-9a-f]{64}$/.test(token)) throw new Q03BoundaryError("invalid_request");
	const socket = createConnection(path);
	try {
		await new Promise<void>((resolve, reject) => {
			let received = "";
			let settled = false;
			const fail = (reason: string) => {
				if (settled) return;
				settled = true;
				console.error(`Q03_PS_REGISTER_${reason}`);
				reject(new Q03BoundaryError("invalid_request"));
			};
			socket.setTimeout(5000, () => fail("timeout"));
			socket.once("error", () => fail("connect"));
			socket.once("end", () => fail("ended"));
			socket.once("connect", () => socket.write(`${JSON.stringify({ op: "register", token })}\n`));
			socket.on("data", (chunk: Buffer) => {
				received += chunk.toString("utf8");
				if (received.length > 4096) { fail("oversized"); return; }
				const end = received.indexOf("\n");
				if (end < 0) return;
				try {
					const result: unknown = JSON.parse(received.slice(0, end));
					if (result === null || typeof result !== "object" || Reflect.get(result, "code") !== 0) {
						const reason: unknown = result !== null && typeof result === "object" ? Reflect.get(result, "reason") : undefined;
						fail(typeof reason === "string" && ["auth", "peer", "same", "child", "parent", "sibling", "other", "bridge"].includes(reason) ? reason : "refused");
						return;
					}
					console.error("Q03_PS_REGISTER_OK");
					settled = true;
					resolve();
				} catch (error) {
					if (!(error instanceof SyntaxError)) throw error;
					fail("invalid_json");
				}
			});
		});
	} finally {
		socket.destroy();
	}
}
