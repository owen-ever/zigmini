// Bug 633 fixture: an engine extension that makes a category child's launch slow. The engine waits at most 5 s for a child launch
// when its parent session closes (omo-task.js settleLaunchesForShutdown(5e3)); a child still starting then is never parked, so a
// cross-session task_send cannot reach it. On a busy Mac a real child launch (a new task host, its extensions) can take that long;
// this delay makes the slow launch certain. Main sessions (with zgw_conv) are not delayed.
const DELAY_MS = 8_000;

export default function slowChildLaunch(pi: { readonly sessionContext: Readonly<Record<string, string>>; on(event: "session_start", handler: () => Promise<void>): void }): void {
	if (pi.sessionContext.zgw_conv) return;
	pi.on("session_start", () => new Promise((resolve) => setTimeout(resolve, DELAY_MS)));
}
