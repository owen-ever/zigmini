import { afterAll, beforeAll, describe, setDefaultTimeout, test } from "bun:test";
import { nativeBuild, build, cleanup, fixture, invoke } from "../fixtures/attachments/documents/native-harness.ts";
import { PDF_BUDGET_GUARDS, type PdfBudgetWorld } from "../fixtures/attachments/documents/pdf-budget-guards.ts";
import { AttachmentService } from "../../src/attachments/service.ts";

// Real PDFKit and Vision through the real helper: only an Apple Silicon Mac can run these.
const native = process.platform === "darwin" && process.arch === "arm64";
// Each helper run owns a 90s kill bound, and the OCR cases start the Vision bootstrap several times.
setDefaultTimeout(240_000);

describe.skipIf(!native)("PDF document budgets through the real helper", () => {
	let world: PdfBudgetWorld;
	beforeAll(async () => {
		await build();
		world = { Service: AttachmentService, helper: await nativeBuild(), fixture, invoke };
	}, 240_000);
	afterAll(cleanup);
	for (const guard of PDF_BUDGET_GUARDS) test(guard.name, () => guard.run(world));
});
