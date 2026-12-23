// Evidence of work 013ff0d3: the same mode sends against a chosen gateway entry (the tree before the fix, or this one), read back
// from the requests that reached the scripted model. Usage: bun before-after.ts <path to src/main.ts> (ZGW_OMO_BIN names the engine).
import { startSendModes } from "../../../test/fixtures/send-modes.ts";

const entry = process.argv[2]!;
const s = await startSendModes({ gatewayEntry: () => entry });
const rows: Record<string, unknown> = {};
const note = ({ seq: _seq, stored: _stored, ...seen }: Awaited<ReturnType<typeof s.turn>>) => seen;
try {
	const ultra = await s.turn("SM_ULTRA", "/skill:ultrawork SM_ULTRA fix the login screen");
	rows.ultra = note(ultra);
	rows.withReference = note(await s.turn("SM_REF", "/skill:ultrawork SM_REF go on", { references: [ultra.seq] }));
	rows.withDocument = note(await s.turn("SM_DOC", "/skill:mass-ulw SM_DOC read it", { attachments: [await s.document("before-after.txt", "body\n")] }));
	await s.rotate();
	rows.firstAfterRotation = note(await s.turn("SM_AFTER", "/skill:ultrawork SM_AFTER go on"));
} finally { await s.world.stop(); }
for (const [name, row] of Object.entries(rows)) console.log("MODE_TURN", name, JSON.stringify(row));
