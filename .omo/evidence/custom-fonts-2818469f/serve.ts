// Work 2818469f: keeps one isolated gateway (rig.ts) running until SIGTERM. bun serve.ts <ko|en> <file that gets its address>
import { writeFileSync } from "node:fs";
import { startRig } from "./rig.ts";

const [language, addressFile] = process.argv.slice(2) as [string, string];
const rig = await startRig();
await fetch(`${rig.web}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language }) });
process.on("SIGTERM", () => void rig.stop().then(() => process.exit(0)));
writeFileSync(addressFile, rig.web);
