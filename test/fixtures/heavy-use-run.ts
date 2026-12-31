/**
 * Improvement 741: one heavy run on a pretended small Mac: `bun heavy-use-run.ts <slot folder> <free MiB> <first-run share MiB>
 * <command...>`. The engine, the slots, the processes and their memory are real; only the free memory is pretended: `free`
 * minus what the commands in the slot folder really use. So the rule can be seen without filling the memory of this Mac.
 */
import { runHeavy } from "../../host/heavy-slot.ts";
import { readHeavySlots } from "../../src/heavy-slots.ts";
import { FIRST_RUN } from "../../src/heavy-use.ts";
import { MIN_AVAILABLE_BYTES } from "../../src/runtime/overlap-policy.ts";
import { childBytes, processReader } from "../../src/runtime/tree-use.ts";

const MIB = 1024 ** 2;
const [dir = "", free = "", share = "", ...command] = process.argv.slice(2);
const real = processReader();
if (real === null) throw new Error("this fixture needs macOS");
const availableBytes = () => MIN_AVAILABLE_BYTES + Number(free) * MIB - readHeavySlots(dir).holders.reduce((sum, { pid }) => sum + childBytes(real, pid), 0);
process.exit(await runHeavy("test", command, {
	dir, reader: { ...real, availableBytes }, firstRun: { ...FIRST_RUN, aloneMs: 300, besideBytes: Number(share) * MIB }, pollMs: 100, notice: () => {},
	env: { PATH: process.env.PATH, HOME: process.env.HOME },
}));
