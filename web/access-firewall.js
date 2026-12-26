// Improvement 700: the external access section while the Windows firewall keeps the phone out. The gateway says so in the
// `firewall` part of /api/access (src/cli/access.ts); a Mac never sends one. web/app.js draws, this file decides.

/**
 * What the section shows: the gateway's sentence, whether it is a problem, whether it can ask again, whether an answer is awaited, and
 * whether the port of the chosen method is still closed. Before a choice, and while the app port is off, the sentence only explains.
 */
export function firewallView(body) {
	if (!body?.firewall) return null;
	const { state, text, held } = body.firewall;
	const chosen = Boolean(body.access) && body.appPort > 0;
	return { text, problem: chosen && state !== "asking", canAsk: chosen && state === "needed", waiting: state === "asking", held: chosen && held };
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
