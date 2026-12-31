import { expect, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, particlesAfterVersion } from "./version-particle.guards.ts";

const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) test(`version-particle guard: ${guard.name}`, () => guard.run(ROOT));

test("the particle rule sees braces, template expressions and brackets, and leaves other words and names alone", () => {
	expect(["{latest}이 나왔습니다", "{to}으로", "{from}(으)로", "(요청 {requested})와", "${input.other.version}은", "${deps.pinnedEngine}이"].map((text) => particlesAfterVersion(text).length))
		.toEqual([1, 1, 1, 1, 1, 1]);
	expect(["{running}(으)로", "{fresh}이"].map((text) => particlesAfterVersion(text).length)).toEqual([1, 1]);
	expect(["{latest} 버전이", "{version}의", "{path}는", "${saved.supported}로", "{current}) 이"].flatMap(particlesAfterVersion)).toEqual([]);
});
