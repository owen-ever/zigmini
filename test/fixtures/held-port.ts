import { connect, createServer, type AddressInfo, type Socket } from "node:net";

export interface HeldPort {
	readonly port: number;
	readonly open: () => void;
	readonly stop: () => void;
}

/** A local port that accepts connections at once and passes them on to `target` only when it is opened, so a test decides when a link comes up. */
export async function heldPort(target: number): Promise<HeldPort> {
	const sockets = new Set<Socket>();
	let waiting: Socket[] | null = [];
	const pass = (from: Socket) => {
		const to = connect(target, "127.0.0.1");
		sockets.add(to);
		for (const [one, other] of [[from, to], [to, from]] as const) {
			one.pipe(other);
			one.on("error", () => other.destroy());
			one.on("close", () => other.destroy());
		}
	};
	const server = createServer((socket) => {
		sockets.add(socket);
		if (waiting === null) pass(socket);
		else waiting.push(socket);
	});
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	return {
		port: (server.address() as AddressInfo).port,
		open: () => {
			const held = waiting ?? [];
			waiting = null;
			held.forEach(pass);
		},
		stop: () => {
			server.close();
			for (const socket of sockets) socket.destroy();
		},
	};
}
