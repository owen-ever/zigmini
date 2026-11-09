// One isolated gateway kept up for browser QA. It stops when the given stop file appears, and on SIGTERM.
import { existsSync, watch, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { pdf, releaseCorpus } from "./scenarios.ts";
import { RuntimeWorld } from "./world.ts";

const [stopFile, stateFile] = process.argv.slice(2);
if (!stopFile || !stateFile) throw new Error("usage: browser-world <stop-file> <state-file>");
const world = await RuntimeWorld.start("ocr");
for (const [name, text] of Object.entries({ "보고서.txt": "T11_BROWSER_KO 한글\n", "qa report.txt": "T11_BROWSER_SPACE\n", "keep.txt": "T11_KEEP\n", "drop.txt": "T11_DROP\n" })) world.files.file(name, text);
if (process.env.ATTACHMENT_BROWSER_NO_PDF !== "1") world.files.file("big.pdf", await pdf("limit300"));
const stopped = Promise.withResolvers<void>();
const watcher = watch(dirname(stopFile), (_event, name) => { if (name === basename(stopFile)) stopped.resolve(); });
process.once("SIGTERM", () => stopped.resolve());
process.once("SIGINT", () => stopped.resolve());
if (existsSync(stopFile)) stopped.resolve();
writeFileSync(stateFile, JSON.stringify({ url: world.server.webUrl, app: world.server.appUrl, gatewayPid: world.server.gatewayPid }));
console.log("T11_BROWSER_GATEWAY_READY");
await stopped.promise;
watcher.close();
await world.stop();
releaseCorpus();
console.log("T11_BROWSER_GATEWAY_STOPPED");
process.exit(0);
