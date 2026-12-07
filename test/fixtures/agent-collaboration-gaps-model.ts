export {};

// Scripted inference server for the engine gap contracts. The actor comes from the definition body marker
// (ACTOR_MARK=<label>; main has none), the phase from the latest owner token or collaboration envelope.
type Step = { readonly name: string; readonly arguments: Readonly<Record<string, unknown>> } | { readonly park: string } | { readonly text: string };
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const parts = (content: unknown): string[] => typeof content === "string" ? [content] : Array.isArray(content) ?
	content.flatMap(part => record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []) : [];
// An owner token, optionally followed by words the engine itself reads (todo 19: "Q1T19_PLAN use ulw-plan" is an explicit ulw-plan request).
const OWNER = /^(Q\d+[A-Z0-9_]*)(?:\s[\s\S]*)?$/;
// Todo 19: words a string argument names that the model fills in from its request: the session's skill workspace (from the system prompt)
// and the plan path the plan-reviewer was given.
const TEMPLATE = /\$(workspace|planPath)\b/g;
const TEMPLATED = /\$(workspace|planPath)\b/;
let script: Record<string, readonly Step[]> = {};
const ordinals = new Map<string, number>();
const observations: { actor: string; phase: string; ordinal: number; requestId: string | null; toolResults: string[]; roles: string; reply?: unknown }[] = [];
// F1-B1: the tools (name and parameter schema) the engine offered in each actor's latest request, so a case can show a granted tool is exposed.
const offered = new Map<string, unknown[]>();
type Gate = ReturnType<typeof Promise.withResolvers<void>>;
const parked = new Map<string, { entered: Gate; release: Gate }>();
const park = (label: string) => {
	let slot = parked.get(label);
	if (!slot) { slot = { entered: Promise.withResolvers(), release: Promise.withResolvers() }; parked.set(label, slot); }
	return slot;
};

function substitute(value: unknown, context: Readonly<Record<string, string | undefined>>): unknown {
	if (typeof value === "string" && TEMPLATED.test(value)) return value.replace(TEMPLATE, (_, key: string) => {
		const resolved = context[key];
		if (resolved === undefined) throw new TypeError(`gaps_placeholder_missing:$${key}`);
		return resolved;
	});
	if (typeof value === "string" && value.startsWith("$")) {
		const resolved = context[value.slice(1)];
		if (resolved === undefined) throw new TypeError(`gaps_placeholder_missing:${value}`);
		return resolved;
	}
	if (Array.isArray(value)) return value.map(item => substitute(item, context));
	if (record(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substitute(item, context)]));
	return value;
}

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__script") {
			const input: unknown = await request.json();
			if (!record(input)) return new Response(null, { status: 400 });
			script = { ...script, ...(input as Record<string, readonly Step[]>) };
			return Response.json({ configured: Object.keys(script).length });
		}
		if (path === "/__observations") return Response.json({ observations });
		if (path === "/__tools") return Response.json(Object.fromEntries(offered));
		if (path.startsWith("/__parked/")) { await park(path.slice(10)).entered.promise; return Response.json({ parked: true }); }
		if (path.startsWith("/__unpark/")) { park(path.slice(10)).release.resolve(); return Response.json({ released: true }); }
		if (path === "/__release-all") { for (const slot of parked.values()) slot.release.resolve(); return Response.json({ released: true }); }
		if (path.endsWith("/models")) return Response.json({ data: [{ id: "fake-1" }] });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) throw new TypeError("gaps_model_input_missing");
		const system = body.messages.filter(m => record(m) && (m.role === "system" || m.role === "developer")).flatMap(m => record(m) ? parts(m.content) : []).join("\n");
		const actor = /ACTOR_MARK=([A-Z][A-Z0-9]*)\b/.exec(system)?.[1] ?? "main";
		const users = [...body.messages].reverse().flatMap(message => record(message) && message.role === "user" ? parts(message.content).reverse() : []);
		// A rotation's first prompt carries the handoff note before the owner's text: its last line is then the owner token.
		const owned = (item: string) => OWNER.test(item) ? item : [item.trim().split("\n").at(-1) ?? ""].find(line => OWNER.test(line));
		const text = users.map(item => item.startsWith("ZGW_COLLABORATION_INPUT ") ? item : owned(item)).find(item => item !== undefined);
		// Todo 19: a native child (a plan-reviewer, a workflow node) has neither; its first user text selects the script key "*:<prefix>".
		const childKey = text !== undefined ? undefined : Object.keys(script).find(key => key.startsWith("*:") && users.some(item => item.includes(key.slice(2))));
		const child = childKey === undefined ? undefined : users.find(item => item.includes(childKey.slice(2)));
		if (text === undefined && childKey === undefined) throw new TypeError("gaps_user_missing");
		const toolResults: string[] = [];
		for (const message of [...body.messages].reverse()) {
			if (!record(message) || message.role !== "tool") break;
			toolResults.unshift(parts(message.content).join(""));
		}
		const context: Record<string, string | undefined> = {};
		// F1-B1: the latest team run and team task this conversation's tools created, for the team task tools that name them.
		const toolTexts = body.messages.flatMap(message => record(message) && message.role === "tool" ? parts(message.content) : []).join("\n");
		context.teamRunId = [...toolTexts.matchAll(/Created team '[^']*' \(([0-9a-f-]{36})\)/g)].at(-1)?.[1];
		context.teamTaskId = [...toolTexts.matchAll(/Created task (\d+):/g)].at(-1)?.[1];
		// F1-r2 (R2-B2): the latest zgw_aside result's tab handle and snapshot revision, for the browser steps on the agent's own tab.
		context.asideHandle = [...toolTexts.matchAll(/"targetHandle"\s*:\s*"([^"]+)"/g)].at(-1)?.[1];
		context.asideRev = [...toolTexts.matchAll(/"snapshotRevision"\s*:\s*"([^"]+)"/g)].at(-1)?.[1];
		const workspace = /Skill workspace: (outputs\/\.skill-workspaces\/[a-f0-9-]+)/.exec(system)?.[1];
		context.workspace = workspace ?? "outputs/.skill-workspaces/no-workspace-issued";
		let phase: string, key: string, reply: unknown, scripted = actor;
		if (text === undefined) {
			phase = childKey!.slice(2); key = childKey!; scripted = "*";
			const plan = /Review the work plan at (\S+?\.md)/.exec(child!)?.[1];
			// Each review of another plan is a new child: its steps start again at the script's first one.
			if (plan !== undefined) { context.planPath = plan; key = `${childKey!}|${plan}`; }
		}
		else if (OWNER.test(text)) { phase = OWNER.exec(text)![1]!; key = `${actor}:${phase}`; }
		else {
			const envelope: unknown = JSON.parse(text.slice("ZGW_COLLABORATION_INPUT ".length));
			if (record(envelope) && envelope.origin === "collaboration_stage" && record(envelope.payload) && typeof envelope.payload.continuationId === "string") {
				// Todo 23: an owner-answered stage continuation; its payload carries the stage outcome and, once sealed, the artifact.
				phase = "stage"; key = envelope.payload.continuationId;
				if (typeof envelope.payload.artifactId === "string") context.stagedArtifactId = envelope.payload.artifactId;
				if (typeof envelope.requestId === "string") context.requestId = envelope.requestId;
			} else if (record(envelope) && envelope.origin === "collaboration_artifact_read" && typeof envelope.continuationId === "string" && record(envelope.read)) {
				// An owner-allowed read continuation: its one allowed call repeats the stored read arguments.
				phase = "read"; key = envelope.continuationId;
				if (typeof envelope.read.requestId === "string") context.readRequestId = envelope.read.requestId;
				if (typeof envelope.read.artifactId === "string") context.readArtifactId = envelope.read.artifactId;
			} else {
			if (!record(envelope) || typeof envelope.activationId !== "string" || typeof envelope.requestId !== "string") throw new TypeError("gaps_envelope_invalid");
			const payload = record(envelope.payload) ? envelope.payload : {};
			phase = payload.direction === "reply" ? "reply" : typeof payload.text === "string" && payload.text.startsWith("ZGW_DECISION_COMMAND ") ? "answer" :
				envelope.origin === "agent_tool_permission" ? "permission" : "request";
			key = envelope.activationId;
			if (phase === "reply") reply = payload;
			context.requestId = envelope.requestId;
			if (typeof envelope.rootId === "string") context.rootId = envelope.rootId;
			// F3 F2: a reply (or permission) turn names the child request; the request this session executes - the one
			// zgw_agent_result must name - is the latest request envelope it received. A request turn has no $parentId.
			if (phase !== "request") {
				const executing = body.messages.flatMap(message => record(message) && message.role === "user" ? parts(message.content) : [])
					.filter(item => item.startsWith("ZGW_COLLABORATION_INPUT ")).map((item): unknown => JSON.parse(item.slice("ZGW_COLLABORATION_INPUT ".length)))
					.filter(item => record(item) && record(item.payload) && item.payload.direction === "request" && typeof item.requestId === "string").at(-1);
				if (record(executing) && typeof executing.requestId === "string") context.parentId = executing.requestId;
			}
			const files = Array.isArray(payload.files) ? payload.files : [];
			if (typeof files[0] === "string") context.file0 = files[0];
			const manifest = Array.isArray(payload.manifest) ? payload.manifest : [];
			if (record(manifest[0]) && typeof manifest[0].id === "string") context.manifest0 = manifest[0].id;
			}
		}
		const staged = toolResults.flatMap(item => {
			try { const parsed: unknown = JSON.parse(item); return record(parsed) && typeof parsed.artifactId === "string" ? [parsed.artifactId] : []; }
			catch (error) { if (error instanceof SyntaxError) return []; throw error; }
		}).at(-1);
		if (staged) context.staged = staged;
		if (Array.isArray(body.tools)) offered.set(scripted === "*" ? `*:${phase}` : actor, body.tools);
		const ordinal = ordinals.get(key) ?? 0;
		ordinals.set(key, ordinal + 1);
		observations.push({ actor, phase, ordinal, requestId: context.requestId ?? null, toolResults,
			roles: body.messages.map(m => record(m) ? String(m.role) : "?").join(","), ...(reply === undefined ? {} : { reply }) });
		const step = script[`${scripted}:${phase}`]?.[ordinal];
		let delta: object, reason = "stop";
		const id = `gaps-${actor}-${key.slice(0, 12)}-${ordinal}`;
		if (step && "park" in step) {
			const slot = park(step.park);
			slot.entered.resolve();
			await slot.release.promise;
			delta = { role: "assistant", content: `PARKED ${step.park}` };
		} else if (step && "text" in step) delta = { role: "assistant", content: step.text };
		else if (step) {
			reason = "tool_calls";
			delta = { role: "assistant", tool_calls: [{ index: 0, id, type: "function",
				function: { name: step.name, arguments: JSON.stringify(substitute(step.arguments, context)) } }] };
		} else delta = { role: "assistant", content: "IDLE" };
		const chunk = (value: object, finish: string | null) => `data: ${JSON.stringify({
			id, object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta: value, finish_reason: finish }],
		})}\n\n`;
		return new Response(chunk(delta, null) + chunk({}, reason) + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("gaps fake model listening");
