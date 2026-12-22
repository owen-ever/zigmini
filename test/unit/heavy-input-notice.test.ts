import { test } from "bun:test";
import { DecisionService } from "../../src/decisions.ts";
import * as notice from "../../src/merge/notice.ts";
import { Store, workNotice } from "../../src/store.ts";
import { staleTerminalReport, WorkRouter } from "../../src/work.ts";
import { GUARDS, type Modules } from "./heavy-input-notice.guards.ts";

const real: Modules = { Store, workNotice, WorkRouter, staleTerminalReport, DecisionService, notice };

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`heavy input notice guard: ${guard.name}`, () => guard.run(real));
