// Improvement 700: the external access section while the Windows firewall keeps the phone out. The gateway says so in the
// `firewall` part of /api/access (src/cli/access.ts); a Mac never sends one. web/app.js draws, this file decides.

/**
 * What the section shows: the gateway's sentence, whether it is a problem, whether it can ask again, whether an answer is awaited, and
 * whether the port of the chosen method is still closed. Before a choice, and while the app port is off, the sentence only explains.
 * `switching`: the answer that is awaited is about the switch for public networks or an unused port, not about the ports of the method.
 */
export function firewallView(body) {
	if (!body?.firewall) return null;
	const { state, text, held } = body.firewall;
	const chosen = Boolean(body.access) && body.appPort > 0;
	const switching = state === "switching", waiting = switching || state === "asking";
	return { text, problem: chosen && !waiting, canAsk: chosen && state === "needed", waiting, switching, held: chosen && held };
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

/**
 * Improvement 820: the switch for public networks, which only a gateway on Windows has. It stands where the rule of Windows is
 * (`publicNetwork` of /api/access) and not where it was pressed: it moves after a yes in the approval window. After a no it stays, and the
 * line under it says so. `draw` draws the switch; `submit` sends the change, draws what the gateway says then, and tells whether it took it.
 */
export function mountPublicNetwork({ row, button, status, t, draw, submit }) {
	let body = null, method = "lan", sending = false;
	/** What was pressed and has not come true yet. */
	let wish = null;
	const paint = () => {
		const now = body?.publicNetwork;
		row.hidden = !now;
		if (!now || now.on === wish) wish = null;
		if (!now) return;
		const waiting = sending || firewallView(body)?.waiting === true;
		draw(button, now.on, waiting || !now.canChange);
		const line = !now.canChange ? now.note
			: wish !== null && !waiting ? t("settings.access.public.refused")
				: now.on && method !== "lan" ? t("settings.access.public.leaves") : now.note;
		status.textContent = line ?? "";
	};
	button.onclick = async () => {
		wish = !body.publicNetwork.on;
		sending = true;
		paint();
		const taken = await submit({ publicNetwork: wish });
		sending = false;
		if (!taken) wish = null;
		paint();
	};
	return {
		/** The last answer of the gateway, and the method that stands in the field: another one than home Wi-Fi takes the rule away. */
		render(answer, chosen) {
			body = answer;
			method = chosen;
			paint();
		},
	};
}

/**
 * Bug 825: the notice of a port that zigmini's rules still open although no phone uses it (`unusedPorts` of /api/access, only on Windows).
 * Only its button asks Windows to close the port. After a no the notice stays, and the line under it says so; after a yes it goes, and
 * `closed` tells, unless the section has to say what still keeps the phone out. `submit` sends the press, draws what the gateway says then,
 * and tells whether it took it.
 */
export function mountUnusedPorts({ row, text, button, status, t, submit, closed }) {
	let body = null, sending = false, pressed = false;
	const paint = () => {
		const left = body?.unusedPorts, waiting = sending || firewallView(body)?.waiting === true;
		row.hidden = !left;
		status.textContent = left && pressed && !waiting ? t("settings.access.unused.refused") : "";
		if (left) {
			text.textContent = left.text;
			button.hidden = !left.canClose;
			button.disabled = waiting;
		} else if (pressed && !waiting) {
			pressed = false;
			if (!firewallView(body)) closed();
		}
	};
	button.onclick = async () => {
		pressed = sending = true;
		paint();
		pressed = await submit({ ask: true });
		sending = false;
		paint();
	};
	return {
		render(answer) {
			body = answer;
			paint();
		},
	};
}
