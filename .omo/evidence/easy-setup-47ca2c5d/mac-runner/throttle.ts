// Work 47ca2c5d: a proxy for one installation that lets a fixed number of bytes through each second, or breaks the line. HTTPS_PROXY of the
// installation names it, so Bun's own downloads and `bun install` both go through it. Usage: bun throttle.ts <port> <bytes per second, 0 = all> <folder>
// The folder holds `bytes` (what came so far) and is asked for `cut` (every connection is broken and no new one is taken) and `stall`
// (the connections stay, and nothing more arrives).
import { existsSync, writeFileSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { join } from "node:path";

const [port, rate, folder] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]!];
const open = new Set<Socket>();
let bytes = 0;
let free = Date.now();
const is = (name: string) => existsSync(join(folder, name));
createServer((client) => {
	if (is("cut")) return client.destroy();
	open.add(client);
	client.on("error", () => {}).on("close", () => open.delete(client));
	client.once("data", (head) => {
		const target = /^CONNECT ([^:\s]+):(\d+)/.exec(head.toString());
		if (target === null) return client.destroy();
		const far = connect(Number(target[2]), target[1]!, () => client.write("HTTP/1.1 200 OK\r\n\r\n"));
		open.add(far);
		far.on("error", () => client.destroy()).on("close", () => { open.delete(far); client.end(); });
		client.on("data", (data) => far.write(data)).on("close", () => far.destroy());
		far.on("data", (data) => {
			bytes += data.length;
			if (is("stall")) return void far.pause();
			if (rate === 0) return void client.write(data);
			// One line for all connections: each piece waits until the pieces before it have gone through.
			far.pause();
			free = Math.max(free, Date.now()) + data.length / rate * 1000;
			setTimeout(() => { client.write(data); if (!is("stall")) far.resume(); }, free - Date.now());
		});
	});
}).listen(port, "127.0.0.1");
setInterval(() => {
	writeFileSync(join(folder, "bytes"), String(bytes));
	if (is("cut")) for (const socket of open) socket.destroy();
}, 200);
