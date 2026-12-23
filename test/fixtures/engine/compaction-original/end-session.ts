interface Runner {
	emitSessionShutdownEvent(runner: unknown, event: { readonly type: "session_shutdown"; readonly reason: string }): Promise<boolean>;
}

/**
 * Ends an engine session of a test as the engine's own runtime does (agent-session-runtime.js dispose): the extensions hear
 * session_shutdown first, then the session goes. `runner` is the engine's core/extensions/runner.js. A session that is only
 * disposed leaves the 300 s timer of the engine's handoff-hint extension behind. It then throws into whatever test of the
 * same process runs at that moment, and that test fails.
 */
export async function endSession(runner: Runner, session: { dispose(): void }): Promise<void> {
	await runner.emitSessionShutdownEvent((session as unknown as { readonly extensionRunner: unknown }).extensionRunner, { type: "session_shutdown", reason: "quit" });
	session.dispose();
}
