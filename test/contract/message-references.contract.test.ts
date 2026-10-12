import { expect, test } from "bun:test";
import { cleanupInbox, connectInboxSocket, type InboxSocket } from "../fixtures/inbox-server.ts";
import { startMessageReferenceServer } from "../fixtures/message-reference-server.ts";
import { hasStartupOnboardingBootstrap } from "../fixtures/onboarding.ts";
import { installedVersions } from "./harness.ts";

test("web and paired app references reach native input and survive history without accepting cross-conversation identities", async () => {
	const { server, sources } = await startMessageReferenceServer();
	const sockets: InboxSocket[] = [];
	try {
		const web = await connectInboxSocket(`${server.webUrl.replace("http:", "ws:")}/ws`);
		sockets.push(web);
		const device = await server.pair();
		const app = await device.connect();
		sockets.push(app);
		if (hasStartupOnboardingBootstrap(installedVersions().omo)) {
			const bootstrap = await server.waitRpc("reference fixture onboarding", (event) => {
				const message = event.message;
				return event.type === "message_end" && event.sessionId === server.mainSessionId &&
					!!message && typeof message === "object" && "customType" in message && message.customType === "omo-onboarding:bootstrap";
			}, 0);
			await server.waitRpc("reference fixture onboarding settled", (event) =>
				event.type === "agent_idle" && event.sessionId === server.mainSessionId,
			server.rpcEvents.indexOf(bootstrap) + 1);
		}
		for (const [index, socket] of [web, app].entries()) {
			const text = `reference-wire-${index}`;
			const after = socket.events.length;
			const accepted = socket.wait((event) => event.type === "message.user", after);
			socket.socket.send(JSON.stringify({
				type: "input.text", conv: "main", data: { text, references: [sources.answer, sources.user] },
			}));
			const stored = await accepted;
			expect(stored.data).toMatchObject({
				text, references: [{ seq: sources.answer, role: "assistant" }, { seq: sources.user, role: "user" }],
			});
			const started = await socket.wait((event) => {
				const data = event.data;
				if (event.type !== "turn.started" || !data || typeof data !== "object" || !("input_ref" in data)) return false;
				const reference = data.input_ref;
				return !!reference && typeof reference === "object" && "message_seq" in reference && reference.message_seq === stored.seq;
			}, after);
			await socket.wait((event) => event.type === "turn.completed", socket.events.indexOf(started) + 1);
			expect(server.harness.fakeModelRequests().some((request) =>
				request.userMessages.some((message) => message.includes(text) && message.includes(`"seq":${sources.answer}`) &&
					message.includes(`"seq":${sources.user}`)))).toBe(true);
		}

		const history = app.wait((event) => event.type === "history", app.events.length);
		app.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
		expect((await history).data).toMatchObject({
			events: expect.arrayContaining([expect.objectContaining({
				type: "message.user", data: expect.objectContaining({
					text: "reference-wire-1", references: expect.arrayContaining([expect.objectContaining({ seq: sources.answer })]),
				}),
			})]),
		});

		const requestsBefore = server.harness.fakeModelRequests().length;
		const rejected = app.wait((event) => event.type === "error", app.events.length);
		app.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "forbidden-reference", references: [sources.other] } }));
		expect((await rejected).data).toMatchObject({ message: "message_reference_unavailable" });
		expect(server.harness.fakeModelRequests()).toHaveLength(requestsBefore);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 90_000);
