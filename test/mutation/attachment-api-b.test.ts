import { test } from "bun:test";
import { rules } from "../fixtures/attachments/api/mutation-rules.ts";
import { runMutation } from "../fixtures/attachments/api/mutation-run.ts";

test("fresh seeded authorization mutants are detected by the named guards (odd rules)", () => runMutation("ATTACHMENT_API_B", rules.filter((_, index) => index % 2 === 1)), 290_000);
