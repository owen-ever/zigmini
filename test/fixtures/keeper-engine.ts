import { KeeperClient, launchKeeper } from "../../src/keeper/client.ts";

/**
 * Stands in for an engine that Windows ends by force: `bun keeper-engine.ts <keeper folder> <pty module> <script>` starts the script in
 * a keeper the way a Windows engine does, prints what the next engine needs, and stays until it is ended.
 */
const [dir, pty, script] = process.argv.slice(2) as [string, string, string];
const client = new KeeperClient(dir, (socket, secret, module, folder) => launchKeeper(socket, secret, module, folder, "win32"));
const kept = await client.start({ command: process.execPath, args: ["-e", script], cols: 80, rows: 24 }, pty);
console.log(JSON.stringify({ record: kept.record, keeper: kept.keeperPid, pid: kept.handle(() => {}).pid }));
setInterval(() => {}, 60_000);
