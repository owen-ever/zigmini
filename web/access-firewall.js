// Improvement 700: the external access section while the Windows firewall keeps the phone out. The gateway says so in the
// `firewall` part of /api/access (src/cli/access.ts); a Mac never sends one. web/app.js draws, this file decides.

/** What the section shows: the gateway's sentence, whether it is a problem, whether it can ask again, and whether an answer is awaited. */
export function firewallView(body) {
	if (!body?.firewall) return null;
	const { state, text } = body.firewall;
	const chosen = Boolean(body.access);
	return { text, problem: chosen && state !== "asking", canAsk: chosen && state === "needed", waiting: state === "asking" };
}

/**
 * Reads the state until the approval window was answered, however long that takes, and gives the last answer. The gateway may
 * restart meanwhile, so a failed read is no end. `gone` ends it: the page has started a newer wait.
 */
export async function untilAnswered({ read, sleep, gone }) {
	for (;;) {
		await sleep();
		if (gone()) return null;
		const body = await read().catch(() => null);
		if (body !== null && !firewallView(body)?.waiting) return body;
	}
}
