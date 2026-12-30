// A copy of a session file with the same shape and sizes and no content: bun scrub.ts <session.jsonl> <copy.jsonl>
const KEEP = new Set(["type","role","customType","id","parentId","timestamp","toolCallId","toolName","provider","model","modelId","api","stopReason","firstKeptEntryId","mimeType","version","engineVersion","thinkingLevel","status","state","kind"]);
const CONTENT = new Set(["text","thinking","data","content","summary","output","arguments","details","textSignature","thinkingSignature","partialJson","title","name","description","command","reason","message","error","path","cwd","file","objective","label"]);
let serial = 0;
const filler = (s: string, key: string): string => { const n = s.length; const seed = String(++serial).padStart(8, "0"); if (key === "data" && n > 200) return ("iVBORw0KGgo" + seed + "A".repeat(n)).slice(0, n); const unit = /[^\x00-\xff]/.test(s) ? "가나다 " : "abc def "; return (seed + unit.repeat(Math.ceil(n / unit.length))).slice(0, n); };
const plain = /^(?:[a-z][a-z0-9_.:-]{0,40}|[0-9a-f-]{8,64}|\d{4}-\d\d-\d\dT[\d:.]+Z)$/i;
function scrub(v: unknown, key: string, inContent: boolean): unknown {
	if (typeof v === "string") return (!inContent && (KEEP.has(key) || (!CONTENT.has(key) && plain.test(v)))) || v.length < 2 ? v : filler(v, key);
	if (Array.isArray(v)) return v.map((x) => scrub(x, key, inContent));
	if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x, k, inContent && !["type", "role", "id", "name", "mimeType"].includes(k))]));
	return v;
}
const [from, to] = process.argv.slice(2) as [string, string];
const lines = (await Bun.file(from).text()).split("\n");
// Object keys are kept, so a word used as a key can stay in the copy: keep the copy in a temporary folder and delete it after the run.
await Bun.write(to, lines.map((l, i) => (l === "" ? l : JSON.stringify(i === 0 ? { ...JSON.parse(l), cwd: "@CWD@" } : scrub(JSON.parse(l), "", false)))).join("\n"));
