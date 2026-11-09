import { afterAll, beforeAll, describe, test } from "bun:test";
import { join } from "node:path";
import { build, cleanup, nativeBuild } from "../fixtures/attachments/documents/native-harness.ts";
import { READ_OCR_GUARDS, type ReadOcrContext } from "../fixtures/attachments/documents/read-ocr-guards.ts";
import { load as loadApi } from "../fixtures/attachments/api/world.ts";
import { load as loadStore } from "./attachment-store.guards.ts";

describe.skipIf(process.platform !== "darwin" || process.arch !== "arm64")("tool-read OCR limits and per-grant message state", () => {
	let context: ReadOcrContext;
	beforeAll(async () => {
		await build();
		const src = join(import.meta.dir, "../../src");
		context = { modules: { ...await loadApi(src), ...await loadStore(src) } as ReadOcrContext["modules"], helper: await nativeBuild() };
	}, 240_000);
	afterAll(cleanup);
	for (const guard of READ_OCR_GUARDS) test(guard.name, () => guard.run(context), 30_000);
});
