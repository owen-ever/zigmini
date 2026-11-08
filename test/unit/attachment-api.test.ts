import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { connectInboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";
import { load } from "../fixtures/attachments/api/world.ts";
import { GUARDS } from "./attachment-api.guards.ts";

test.skipIf(process.platform !== "darwin")("real WS hello reports the host-file capability only when declared and available", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "attachment-capability-")));
	const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
	for (const name of ["document-reader", "host-selector"]) writeFileSync(join(root, name), "#!/bin/sh\n", { mode: 0o755 });
	const built = { sourceSha256: "a".repeat(64), buildSha256: sha("#!/bin/sh\n") };
	writeFileSync(join(root, "manifest.json"), JSON.stringify({ executables: { "document-reader": built, "host-selector": built } }));
	const snapshotFor = async (server: Awaited<ReturnType<typeof startInboxServer>>, capabilities?: unknown) => {
		const web = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`);
		const seen = web.wait(event => event.type === "state.snapshot", web.events.length, 30_000);
		web.socket.send(JSON.stringify({ type: "hello", data: { client: "capability-test", version: "1", ...(capabilities === undefined ? {} : { capabilities }) } }));
		const event = await seen;
		await web.close();
		return event.data as { capabilities?: unknown };
	};
	const available = await startInboxServer({ env: { ZGW_DOCUMENT_READER_DIR: root } });
	try {
		expect((await snapshotFor(available, { hostFileAttachments: 1 })).capabilities).toEqual({ hostFileAttachments: 1 });
		expect((await snapshotFor(available)).capabilities).toBeUndefined();
	} finally { await available.stop(); }
	const closed = await startInboxServer({ env: { ZGW_DOCUMENT_READER_DIR: join(root, "missing") } });
	try {
		expect((await snapshotFor(closed, { hostFileAttachments: 1 })).capabilities).toBeUndefined();
	} finally {
		await closed.stop();
		renameSync(root, join(homedir(), ".Trash", `${basename(root)}-${Date.now()}`));
	}
}, 90_000);

for (const guard of GUARDS) test(guard.name, async () => guard.run(await load(join(import.meta.dir, "../../src"))), 20_000);
