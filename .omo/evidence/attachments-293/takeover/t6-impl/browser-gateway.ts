import { copyFileSync, mkdirSync, renameSync, watch, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { build, cleanup, fixture } from "../../../../../test/fixtures/attachments/host-selector/harness.ts";
import { startInboxServer } from "../../../../../test/fixtures/inbox-server.ts";

// Real gateway on its own port and home. Only the selector's Home root points at a fixture, via its test-only build flag.
const stopFile = process.argv[2];
if (!stopFile) throw new Error("stop_file_required");
const world = fixture();
world.file("qa-report.html", "<script>alert('T6_BROWSER_SENTINEL')</script>");
const binary = await build();
const assets = join(world.temp, "assets");
mkdirSync(assets, { mode: 0o700 });
copyFileSync(binary, join(assets, "document-reader"));
writeFileSync(join(assets, "manifest.json"), JSON.stringify({ sourceSha256: "a".repeat(64), buildSha256: "b".repeat(64) }));
const server = await startInboxServer({
	cleanupRoot: async root => renameSync(root, join(homedir(), ".Trash", `${basename(root)}-${Date.now()}`)),
	env: { ZGW_DOCUMENT_READER_DIR: assets, HOST_SELECTOR_TEST_HOME: world.home, HOST_SELECTOR_TEST_COMPUTER: world.computer },
});
// Byte-for-byte relay on the IPv6 loopback records exactly what the browser sent for http://localhost without changing it.
const wire: { direction: string; head: string }[] = [];
const wireFile = process.argv[3];
if (!wireFile) throw new Error("wire_file_required");
const port = Number(new URL(server.webUrl).port);
const record = (direction: string, data: Buffer) => {
	const text = data.toString("latin1");
	if (!/^(?:GET|POST) \/api\/(?:host-file-pickers|attachments)|^HTTP\/1\.1 /.test(text)) return;
	const head = text.slice(0, text.indexOf("\r\n\r\n")).replace(/([a-f0-9]{64})/g, "<64hex>");
	wire.push({ direction, head });
};
const relay = createServer(client => {
	const upstream = connect(port, "127.0.0.1");
	client.on("data", data => { record("browser->gateway", data); upstream.write(data); });
	upstream.on("data", data => { record("gateway->browser", data); client.write(data); });
	client.on("close", () => upstream.destroy());
	upstream.on("close", () => client.destroy());
	client.on("error", () => upstream.destroy());
	upstream.on("error", () => client.destroy());
});
await new Promise<void>((resolve, reject) => { relay.once("error", reject); relay.listen(port, "::1", resolve); });
const stopped = Promise.withResolvers<void>();
const watcher = watch(join(stopFile, ".."), (_event, name) => { if (name === basename(stopFile)) stopped.resolve(); });
console.log(`T6_GATEWAY_READY ${server.webUrl}`);
await stopped.promise;
watcher.close();
relay.close();
writeFileSync(wireFile, JSON.stringify(wire, null, 1));
await server.stop();
cleanup();
console.log("T6_GATEWAY_STOPPED");
