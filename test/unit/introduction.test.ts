import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import taskControl from "../../host/omo-bridge/task-control.ts";
import * as introduction from "../../src/introduction.ts";
import { GUARDS } from "./introduction.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const quotes = (path: string) => read(path).split("\n").filter((line) => line.startsWith("> "));

for (const guard of GUARDS) test(`improvement 886 guard: ${guard.name}`, () => guard.run({ ...introduction, taskControl }));

for (const [file, readme, manual] of [
	["assets/agent/introduction.md", "README.md", "docs/manual.md"],
	["assets/agent/introduction.ko.md", "README.ko.md", "docs/manual.ko.md"],
] as const) {
	test(`${file} quotes the sentence that opens ${readme}`, () => {
		expect(quotes(file)).toEqual([quotes(readme)[0]!]);
	});

	test(`${file} sends deeper questions to ${manual}`, () => {
		const paths = [...read(file).matchAll(/`(\.\.\/[^`]+)`/g)].map((match) => join(dirname(file), match[1]!));
		expect(paths).toEqual([manual]);
	});
}
