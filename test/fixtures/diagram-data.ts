/** Synthetic source only. No diagram field is executable or fetchable. */
const flow = {
	version: 1, title: "Request flow",
	nodes: [{ id: "request", label: "Request" }, { id: "reply", label: "Reply" }],
	edges: [{ from: "request", to: "reply" }],
};
const fence = (body: unknown) => `\`\`\`zigmini-diagram\n${JSON.stringify(body)}\n\`\`\``;
const flowSource = fence(flow);
const branching = fence({
	version: 1, title: "Branch and merge",
	nodes: [
		{ id: "start", label: "Start" }, { id: "left", label: "Left branch" },
		{ id: "right", label: "Right branch" }, { id: "merge", label: "Merge" },
		{ id: "root", label: "Disconnected root" },
	],
	edges: [
		{ from: "start", to: "left" }, { from: "start", to: "right" },
		{ from: "left", to: "merge" }, { from: "right", to: "merge" },
	],
});
export const DIAGRAM_IMAGE = "diagram-pixel.png";
export const DIAGRAM_IMAGE_BYTES = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3ioAAAAASUVORK5CYII=", "base64");

export const DIAGRAM_FIXTURES = [
	{ id: "flow", source: flowSource },
	{ id: "branching", source: branching },
	{ id: "malformed", source: '```zigmini-diagram\n{"version":1,"nodes":[\n```' },
	{ id: "unfinished", source: flowSource.slice(0, -4) },
	{ id: "unsupported", source: fence({ ...flow, version: 3 }) },
	{ id: "groups", source: fence({
		version: 2, title: "Cache read",
		groups: [{ id: "ui", label: "Client" }, { id: "gw", label: "Gateway" }, { id: "data", label: "Storage" }],
		nodes: [
			{ id: "client", label: "Browser", group: "ui" }, { id: "api", label: "API", group: "gw", changed: true },
			{ id: "cache", label: "Cache", group: "gw" }, { id: "db", label: "Database", group: "data" }, { id: "log", label: "Audit log" },
		],
		edges: [
			{ from: "client", to: "api", label: "request" }, { from: "api", to: "cache" },
			{ from: "api", to: "db", label: "miss" }, { from: "db", to: "cache", bidirectional: true },
		],
	}) },
	{ id: "loop", source: fence({
		version: 2, title: "Answer with a retry loop",
		nodes: [{ id: "q", label: "Question" }, { id: "n", label: "Answer" }, { id: "f", label: "Fix" }, { id: "c", label: "Check" }],
		edges: [
			{ from: "q", to: "n" }, { from: "n", to: "f" }, { from: "f", to: "q", label: "retry" },
			{ from: "f", to: "c", label: "ok" }, { from: "c", to: "q", label: "again" },
		],
	}) },
	{ id: "v1-label", source: fence({ ...flow, edges: [{ from: "request", to: "reply", label: "yes" }] }) },
	{ id: "cyclic", source: fence({ ...flow, edges: [{ from: "request", to: "reply" }, { from: "reply", to: "request" }] }) },
	{ id: "hostile", source: fence({
		version: 1, title: "<script>not executable</script>",
		nodes: [
			{ id: "html", label: '<img src=x onerror="alert(1)">' },
			{ id: "url", label: "https://example.invalid/inert" },
			{ id: "markdown", label: "**not bold** [plain](javascript:alert(1))" },
		],
		edges: [{ from: "html", to: "url" }, { from: "url", to: "markdown" }],
	}) },
	{ id: "mixed", source: [
		"Ordinary **text**, selectable words, and `inline code`.",
		"```typescript\nconst answer = 42;\n```",
		"| Column | Value |\n| --- | --- |\n| Status | ready |",
		`![Local fixture pixel](/api/media/${DIAGRAM_IMAGE})`,
		flowSource,
		"Ordinary trailing text remains after the diagram.",
	].join("\n\n") },
] as const;

export type DiagramFixture = (typeof DIAGRAM_FIXTURES)[number];
export function diagramFixture(id: string): DiagramFixture {
	const fixture = DIAGRAM_FIXTURES.find((entry) => entry.id === id);
	if (!fixture) throw new Error("unknown_diagram_fixture");
	return fixture;
}

/** The first SSE chunk always leaves a fence unfinished, including mixed Markdown. */
export function diagramPartial(fixture: DiagramFixture): string {
	const start = fixture.source.indexOf("```zigmini-diagram");
	return fixture.source.slice(0, start + "```zigmini-diagram\n".length + 12);
}
