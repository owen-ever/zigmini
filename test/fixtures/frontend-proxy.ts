import { connect as connectTcp, createServer, type Socket as TcpSocket } from "node:net";

type ProxyPair = { readonly downstream: TcpSocket; readonly upstream: TcpSocket };

/**
 * A TCP relay in front of the bridge. `pause()` stops reading what the bridge sends, so the bridge's buffer for that
 * gateway link fills as it does when a gateway stops reading its frames (bridge.log `frontend backpressure applied`).
 * `sever()` drops every relayed connection at once; `stop()` also closes the listener.
 */
export type FrontendProxy = {
	readonly url: string;
	readonly pause: () => void;
	readonly resume: () => void;
	readonly sever: () => void;
	readonly stop: () => Promise<void>;
};

export async function frontendProxy(targetPort: number): Promise<FrontendProxy> {
	const pairs = new Set<ProxyPair>();
	const server = createServer((downstream) => {
		const upstream = connectTcp({ host: "127.0.0.1", port: targetPort });
		const pair = { downstream, upstream };
		pairs.add(pair);
		downstream.pipe(upstream);
		upstream.pipe(downstream);
		downstream.once("close", () => {
			upstream.destroy();
			pairs.delete(pair);
		});
		upstream.once("close", () => {
			downstream.destroy();
			pairs.delete(pair);
		});
	});
	await new Promise<void>((resolve, reject) => {
		server.once("listening", resolve);
		server.once("error", reject);
		server.listen(0, "127.0.0.1");
	});
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("frontend_proxy_address_missing");
	const sever = () => {
		for (const { downstream, upstream } of pairs) {
			downstream.destroy();
			upstream.destroy();
		}
	};
	return {
		url: `ws://127.0.0.1:${address.port}`,
		// A paused source is resumed by pipe() when its destination drains, so pausing also unpipes it.
		pause: () => {
			for (const { downstream, upstream } of pairs) {
				upstream.unpipe(downstream);
				upstream.pause();
			}
		},
		resume: () => {
			for (const { downstream, upstream } of pairs) upstream.pipe(downstream);
		},
		sever,
		stop: async () => {
			sever();
			await new Promise<void>((resolve, reject) => {
				server.close((error) => error ? reject(error) : resolve());
			});
		},
	};
}
