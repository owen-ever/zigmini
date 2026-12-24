import { existsSync } from "node:fs";
import { join } from "node:path";

// Bug 718, engine side: while the file `hold-start` is in the session's folder, every turn takes 400 ms longer to start.
interface Api { on(event: "before_agent_start", handler: (event: unknown, ctx: { readonly cwd: string }) => Promise<void>): void }
export default function holdStart(pi: Api): void {
	pi.on("before_agent_start", async (_event, ctx) => { if (existsSync(join(ctx.cwd, "hold-start"))) await Bun.sleep(400); });
}
