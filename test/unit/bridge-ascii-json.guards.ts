import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Wire from "../../host/omo-bridge/ascii-json.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export const GUARDS: readonly Guard<typeof Wire>[] = [{
	name: "large-unicode-json-remains-ascii-and-round-trips",
	run: ({ asciiJson }) => {
		const value = {
			type: "agent_end",
			text: `${"한글 메시지 😀 é ".repeat(6000)}\ud800 end`,
			nested: [{ path: "~/작업", quote: "\"따옴표\" \\ 역슬래시" }],
		};
		const line = JSON.stringify(value);
		const wire = asciiJson(line);
		ok(Buffer.byteLength(line) > 65_536);
		ok(/^[\x00-\x7f]*$/.test(wire));
		ok(wire.includes("\\ud83d\\ude00"));
		deepStrictEqual(JSON.parse(wire), value);
		strictEqual(asciiJson('{"a":"plain"}'), '{"a":"plain"}');
	},
}];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/ascii-json.ts", anchor: "\treturn line.replace(", lines: 1 },
];

export const load = async (_src: string, root: string): Promise<typeof Wire> =>
	await import(join(root, "host/omo-bridge/ascii-json.ts"));
