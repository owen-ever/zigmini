import { test } from "bun:test";
import * as storage from "../../src/store.ts";
import * as decisions from "../../src/decisions.ts";
import { QUESTION_GUARDS, type QuestionModules } from "./agent-collaboration-questions.guards.ts";

const source = process.env.QUESTIONS_MUTATION_SOURCE;
const modules: QuestionModules = source
	? { storage: await import(`${source}/store.ts`), decisions: await import(`${source}/decisions.ts`) } : { storage, decisions };
for (const guard of QUESTION_GUARDS) test(guard.name, () => guard.run(modules));
