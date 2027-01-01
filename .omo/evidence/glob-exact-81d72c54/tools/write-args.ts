// Stands in for fd in the phase `args` of find-exact-check.ts. Build: bun build --compile write-args.ts --outfile write-args
import { writeFileSync } from "node:fs";
writeFileSync(process.env.ARGS_FILE!, JSON.stringify(process.argv.slice(2)));
