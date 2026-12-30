// Work 2a31df47, the switches that slide: runs one step by hand, to look at the page while a check is written.
//   {"cmd": ["bun", ".omo/evidence/switch-slide-2a31df47/step.ts", "<look as JSON>", "<file with the step's code>", "[folder for pictures]", "[film to join]", "[pictures a second]"]}
import { readFileSync } from "node:fs";
import { film, repl, step } from "./browser.ts";

const [look, code, pictures, target, fps] = process.argv.slice(2);
if (!look || !code) throw new Error("usage: bun step.ts <look as JSON> <file with the step's code> [folder for pictures] [film] [pictures a second]");
const ran = await repl(step(JSON.parse(look), readFileSync(code, "utf8")), pictures || undefined);
console.log(JSON.stringify(ran, null, 1));
if (target && pictures && ran.ok && ran.shots > 0) console.log(`FILM exit=${await film(pictures, target, Number(fps || 60))}`);
process.exit(ran.ok ? 0 : 1);
