// Improvement 1060: runs this branch's guards of the usage panel (test/unit/usage-web.guards.ts) on the page of another tree.
//   bun guards-on-page.ts <folder that holds web/>
import { GUARDS, load } from "../../../test/unit/usage-web.guards.ts";

const page = await load("", process.argv[2]!);
let failed = 0;
for (const guard of GUARDS) {
	try {
		await guard.run(page);
	} catch (error) {
		failed++;
		console.log(`FAILED ${guard.name}: ${(error as Error).message.split("\n")[0]}`);
	}
}
console.log(`GUARDS ${GUARDS.length}, failed ${failed}`);
