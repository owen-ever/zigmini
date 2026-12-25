import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { join } from "node:path";

export interface ProviderProxy {
	/** Sends a process to this proxy and has it trust the certificate of its server. */
	readonly env: Readonly<Record<string, string>>;
	/** The addresses outside `hosts` that a process asked for; each was refused. */
	readonly refused: readonly string[];
	close(): Promise<void>;
}

/**
 * Answers for real provider addresses on this computer: an HTTP proxy that leads `hosts` to one local HTTPS server and refuses every
 * other address, so a real engine can run its own sign-in and usage code without a network. `folder` gets the certificates.
 */
export async function startProviderProxy(folder: string, hosts: readonly string[], answer: (request: Request, url: URL) => Response | Promise<Response>): Promise<ProviderProxy> {
	mkdirSync(folder, { recursive: true });
	const openssl = (...args: string[]) => execFileSync("/usr/bin/openssl", args, { cwd: folder, stdio: ["ignore", "pipe", "pipe"] });
	writeFileSync(join(folder, "leaf.ext"), `subjectAltName=${hosts.map((host) => `DNS:${host}`).join(",")}\n`);
	openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "1", "-subj", "/CN=test ca");
	openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=test provider");
	openssl("x509", "-req", "-in", "leaf.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "1", "-extfile", "leaf.ext", "-out", "leaf.pem");
	const server = Bun.serve({
		port: 0, hostname: "127.0.0.1", tls: { cert: readFileSync(join(folder, "leaf.pem")), key: readFileSync(join(folder, "leaf.key")) },
		fetch: (request) => answer(request, new URL(request.url)),
	});
	const refused: string[] = [], sockets = new Set<Socket>();
	const proxy = createServer((client) => {
		sockets.add(client);
		client.once("close", () => sockets.delete(client));
		client.on("error", () => client.destroy());
		client.once("data", (head) => {
			const target = /^CONNECT ([^:\s]+):\d+ /.exec(head.toString("latin1"))?.[1] ?? "(plain http)";
			if (!hosts.includes(target)) {
				refused.push(target);
				client.end("HTTP/1.1 403 Forbidden\r\n\r\n");
				return;
			}
			const upstream = connect(server.port!, "127.0.0.1", () => {
				client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
				client.pipe(upstream).pipe(client);
			});
			upstream.on("error", () => client.destroy());
			client.once("close", () => upstream.destroy());
		});
	});
	await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
	const url = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
	return {
		env: { HTTPS_PROXY: url, HTTP_PROXY: url, NO_PROXY: "127.0.0.1,localhost", NODE_EXTRA_CA_CERTS: join(folder, "ca.pem") },
		refused,
		close: async () => {
			for (const socket of sockets) socket.destroy();
			await new Promise<void>((resolve) => proxy.close(() => resolve()));
			await server.stop(true);
		},
	};
}
