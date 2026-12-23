import { dirname } from "node:path";
import { type Env, main, parseArgs, runUnslotted } from "../heavy-slot.ts";
import { heavySlotsDir } from "../heavy-slots.ts";
import { heavySlotsEnabled } from "../heavy-switch.ts";
import { resolveLanguage } from "./messages.ts";

/**
 * `zigmini heavy <kind> [--clean-env] [--limit <minutes>] -- <command...>`, `zigmini heavy cancel ...` (improvement 514
 * todo 12) and `zigmini heavy check -- <command...>` (improvement 741). The arguments go to the slot engine's own command
 * entry (`run` is put in front of the kind), so there is one argument parser, and its texts name `zigmini heavy`. With the
 * 헤비슬롯 switch off the command runs at once through the engine's run without a slot (runUnslotted): a time limit only when
 * `--limit` is given, the stop signals of a slot run, and a history line of what the command used.
 */
export async function heavyCommand(args: readonly string[], env: Env = process.env,
	engine: (args: readonly string[]) => Promise<number> = (engineArgs) => main(engineArgs, "cli")): Promise<number> {
	const dir = heavySlotsDir(env);
	const lang = resolveLanguage(dirname(dir), env);
	const parsed = parseArgs(["run", ...args], lang, "cli");
	const own = "cancel" in parsed || "check" in parsed;
	if (own || heavySlotsEnabled(dir)) return engine(own ? args : ["run", ...args]);
	if ("error" in parsed) {
		console.error(parsed.error);
		return 2;
	}
	return runUnslotted(parsed.kind, parsed.command, { env, dir, lang, clean: parsed.clean, history: true, ...(parsed.limitMs === null ? {} : { limitMs: parsed.limitMs }) });
}
