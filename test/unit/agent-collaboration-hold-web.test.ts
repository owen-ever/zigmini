import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import decisionStrings from "../../web/i18n/decisions.js";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { cssDeclared, PHONE } from "../fixtures/web-page.ts";
import { GUARDS, load, MUTATION_REGIONS } from "./agent-collaboration-hold-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Web side of the artifact review hold (agent-collaboration-292 owner gap, hold UI). The guard cases are the mutation
// watchers of the new web/decisions.js functions (test/mutation/agent-collaboration-hold-web.test.ts runs them against
// mutated copies); the cases below check the dictionaries and the app.js / style.css contract the browser QA selects on.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const modules = await load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`artifact review hold web guard: ${guard.name}`, async () => await guard.run(modules));

test("hold UI dictionaries: every decisions.artifact key exists in English and Korean, the Korean is polite speech, the English carries no Korean, every finding kind of the checker has a label", () => {
	expect(dictionaryProblems(decisionStrings)).toEqual([]);
	const en = decisionStrings.en as Record<string, string>, ko = decisionStrings.ko as Record<string, string>;
	const keys = Object.keys(en).filter((key) => key.startsWith("decisions.artifact."));
	expect(keys.length).toBeGreaterThanOrEqual(40);
	for (const key of keys) {
		expect(ko[key], key).toBeTruthy();
		expect(en[key], key).not.toMatch(/[\u3131-\uD79D]/);
		if (/[.!]$/.test(ko[key]!)) expect(ko[key], key).toMatch(/(니다|세요)[^가-힣]*$/);
	}
	const kinds = read("src/security-check.ts").match(/^export const KIND_LABELS[\s\S]*?^\};/m)?.[0] ?? "";
	const labelled = [...kinds.matchAll(/^\t"([a-z-]+)": \{/gm)].map((match) => match[1]);
	expect(labelled.length).toBeGreaterThanOrEqual(9);
	for (const kind of labelled) expect(en[`decisions.artifact.kind.${kind}`], kind).toBeTruthy();
});

test("hold UI app.js: the inbox draws the review card from the pure view, answers through the owner client with a fresh request per click, keeps the outcome listed, and follows decision.updated", () => {
	const app = read("web/app.js");
	expect(app).toContain("\tartifactReviewOutcome, artifactReviewRequest, artifactReviewView, isArtifactReview,\n} from \"./decisions.js\";");
	expect(appFunction(app, "renderInboxItem")).toContain("if (isArtifactReview(decision)) return renderArtifactReviewItem(decision);");
	const render = appFunction(app, "renderArtifactReviewItem");
	expect(render).toContain("const view = artifactReviewView(decision, { agentName: agentDisplayName, mainName: agentName });");
	expect(render).toContain('make("li", "inbox-item kind-artifact-review inbox-item-tool")');
	expect(render).toContain("li.dataset.holdId = view.holdId;");
	expect(render).toContain("li.dataset.reviewState = view.state;");
	expect(render).toContain("view.chip ?? STATUS_LABELS[decision.status] ?? decision.status");
	expect(render).not.toMatch(/\bt\(`/);
	expect(render).toContain("dd.dataset.row = row.key;");
	expect(render).toContain('make("p", "inbox-tool-note inbox-review-unscanned", view.warning)');
	expect(render).toContain('make("div", "inbox-note inbox-review-outcome", view.outcome)');
	expect(render).toContain('noteEl.setAttribute("role", "status");');
	expect(render).toContain("const shown = note && (note.error || !view.outcome) ? note : null;");
	expect(render).toContain("button.dataset.choice = choice.choice;");
	expect(render).toContain("button.disabled = busy || !inbox.online;");
	expect(render).toContain("button.onclick = () => void reviewArtifactHold(decision, choice.choice);");
	expect(render).toContain("} else if (!isUnresolved(decision) && inbox.reviewed.has(decision.id)) {");
	const review = appFunction(app, "reviewArtifactHold");
	expect(review).toContain("const request = artifactReviewRequest(decision, choice);");
	expect(review).toContain("if (!request || inbox.reviewBusy.has(decision.id) || !inbox.online) return;");
	expect(review).toContain("const { status, body } = await collaborationFetch(request);");
	expect(review).toContain("const outcome = artifactReviewOutcome(status, body);");
	expect(review).toContain("noteFor(decision.id, outcome.line, !outcome.ok);");
	expect(review).toContain('if (outcome.kind === "conflict" || outcome.kind === "gone" || outcome.kind === "network") void loadDecisionDetail(decision.id, null, { refresh: true });');
	expect(app).toContain("\treviewed: new Map(),\n\treviewBusy: new Set(),\n");
	expect(appFunction(app, "renderInboxList")).toContain("const kept = new Map([...inbox.reviewed].filter(([id]) => !inbox.state.items.has(id)));");
	expect(appFunction(app, "onDecisionUpdated")).toContain("if (inbox.reviewed.has(decision.id) && decision.revision >= (inbox.reviewed.get(decision.id)?.revision ?? 0)) inbox.reviewed.set(decision.id, decision);");
	expect(appFunction(app, "collaborationFetch")).toContain("...(await collaborationOwnerHeaders(retried))");
});

test("hold UI style.css: the warning uses the warn token, the outcome the text token, and phone widths keep 44px targets on the card's buttons", () => {
	const css = read("web/style.css");
	expect(cssDeclared(css, ".inbox-review-unscanned", "color")).toBe("var(--warn-ink)");
	expect(cssDeclared(css, ".inbox-review-outcome", "color")).toBe("var(--ink)");
	for (const button of [".inbox-tool-choices .btn", ".inbox-review-hide"]) expect(cssDeclared(css, button, "min-height", PHONE), button).toBe("44px");
	expect(css).not.toMatch(/\.inbox-review[^{]*\{[^}]*#[0-9a-fA-F]{3,6}/);
});

test("the guards cover every new artifact review function of web/decisions.js (the mutation run samples these regions)", () => {
	const source = read("web/decisions.js");
	const section = source.slice(source.indexOf("export const ARTIFACT_REVIEW_PURPOSE"));
	const exported = [...section.matchAll(/^(?:export )?function (\w+)/gm)].map((match) => match[1]);
	expect(exported.length).toBeGreaterThanOrEqual(9);
	for (const name of exported) expect(MUTATION_REGIONS.some((region) => region.anchor.includes(`function ${name}`)), name).toBe(true);
	for (const region of MUTATION_REGIONS) expect(source, region.anchor).toContain(region.anchor);
	expect(GUARDS.length).toBeGreaterThanOrEqual(6);
});
