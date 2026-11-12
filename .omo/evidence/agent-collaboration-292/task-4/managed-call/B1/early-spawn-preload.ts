import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";

// Only this disposable test process changes; Bun.spawn itself remains real.
const missingExecutable = join(tmpdir(), "b1-missing-bun");
assert.equal(existsSync(missingExecutable), false);
Object.defineProperty(process, "execPath", { value: missingExecutable });
