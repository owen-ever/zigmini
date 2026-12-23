import { dirname } from "node:path";
import { type Env, main, parseArgs, runUnslotted } from "../heavy-slot.ts";
import { heavySlotsDir } from "../heavy-slots.ts";
import { heavySlotsEnabled } from "../heavy-switch.ts";
import { resolveLanguage } from "./messages.ts";

/**
 * `zigmini heavy <kind> [--clean-env] [--limit <minutes>] -- <command...>` and `zigmini heavy cancel ...` (improvement 514
 * todo 12). The arguments go to the slot engine's own command entry (`run` is put in front of the kind), so there is one
 * argument parser, and its texts name `zigmini heavy`. With the 헤비슬롯 switch off the command runs at once through the
 * engine's run without a slot (runUnslotted): no slot folder, a time limit only when `--limit` is given, and the stop signals of a slot run.
 */
export async function heavyCommand(args: readonly string[], env: Env = process.env,
	engine: (args: readonly string[]) => Promise<number> = (engineArgs) => main(engineArgs, "cli")): Promise<number> {
	const engineArgs = args[0] === "cancel" ? args : ["run", ...args];
	const dir = heavySlotsDir(env);
	if (args[0] === "cancel" || heavySlotsEnabled(dir)) return engine(engineArgs);
	const lang = resolveLanguage(dirname(dir), env);
	const parsed = parseArgs(engineArgs, lang, "cli");
	if ("error" in parsed) {
		console.error(parsed.error);
		return 2;
	}
	if ("cancel" in parsed) return engine(engineArgs);
	return runUnslotted(parsed.kind, parsed.command, { env, dir, lang, clean: parsed.clean, ...(parsed.limitMs === null ? {} : { limitMs: parsed.limitMs }) });
}
