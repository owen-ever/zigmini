import { REPO_SCRIPT, sandbox } from "../unit/android-build-lock.guards.ts";

// Bug 141 probe, run as a child of test/unit/android-build-lock.test.ts: starts a build whose fake docker blocks on its
// FIFO, prints the sandbox, and waits until the test SIGKILLs this process. No cleanup of its own ever runs.

const s = sandbox(REPO_SCRIPT);
const run = s.start("A", { FAKE_RELEASE: s.fifo("release-a") });
await run.waitFor("stdout", "STARTED A");
console.log(`SANDBOX ${s.dir}`);
await new Promise(() => {});
