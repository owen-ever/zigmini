import { existsSync, watch, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

// Bug 704: holds an engine session at an exact moment while a file exists in `<session cwd>/../probe`.
// `hold-turn-start`: a turn an eval cell's notice starts waits in before_agent_start, as in the incident, where the memory
// extension's handler still ran when the drained session closed. `hold-between`: a work waits after a step's tool result was
// recorded and before the next model request; `between.entered` says that it got there.
type Handler<E> = (event: E, ctx: { readonly cwd: string; readonly sessionManager: { getSessionFile(): string | undefined } }) => Promise<void>;
interface Api {
	on(event: "before_agent_start", handler: Handler<{ readonly prompt: string }>): void;
	on(event: "turn_end", handler: Handler<unknown>): void;
}

async function gone(path: string): Promise<void> {
	await new Promise<void>((resolve) => {
		const look = () => {
			if (existsSync(path)) return;
			watcher.close();
			resolve();
		};
		const watcher = watch(dirname(path), look);
		look();
	});
}

export default function holdTurnStart(pi: Api): void {
	pi.on("before_agent_start", async (event, ctx) => {
		const hold = join(ctx.cwd, "..", "probe", "hold-turn-start");
		if (event.prompt.includes("Detached eval cell") && existsSync(hold)) await gone(hold);
	});
	pi.on("turn_end", async (_event, ctx) => {
		const hold = join(ctx.cwd, "..", "probe", "hold-between");
		if (!existsSync(hold) || !ctx.sessionManager.getSessionFile()?.includes("zgw-work-")) return;
		writeFileSync(join(dirname(hold), "between.entered"), "");
		await gone(hold);
	});
}
