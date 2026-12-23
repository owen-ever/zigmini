/**
 * 357 plan todo 6 (R-8, R-18): the shipping manifest of the pinned engine (src/engine/compat.json) binds the two
 * compaction-original patches to the real stock bytes of that version. The happy guard checks the shipping manifest against
 * the engine under test (stock and candidate trees: the built contract test engine, or check-omo's candidate, bug 418) and an independent replay of the chain. The failure guards build a sparse copy of the real stock files with
 * the real installer and show that a wrong order, a wrong hash or a missing file is refused before any candidate exists,
 * so no engine process can start on it. The production engine under ~/.zigmini is never read or written here.
 */
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { engineBuildId } from "../../src/engine/build-id.ts";
import type * as Installer from "../../src/engine/install.ts";
import { engineRoots, MANIFEST, PATCH, PAYLOAD_PATCH, patchedTexts, PIN } from "../fixtures/engine/compaction-original/lab.ts";
import type { Guard } from "../fixtures/mutation.ts";

type Manifest = Installer.PatchManifest & { revision: number; candidate: string; patches: string[]; files: Installer.PatchManifest["files"][number][] };
type Modules = { readonly installer: typeof Installer; readonly applyPatch: (patch: string, read: (path: string) => string) => Map<string, string>;
	readonly src: string; readonly root: string };

const sha = (data: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");
const PATCH_DIR = "host/omo-check/patches";
/**
 * The one table of exact bindings of the pinned manifest. A patch or pin change updates only this table.
 * `patches`: sha256 of every chain patch (the manifest entries before the two 357 patches), in manifest order.
 * `chainFilesSha256`: sha256 of JSON.stringify of the chain's file entries (every entry before the 357 entries) with
 * patchedSha256 recomputed by replaying only the chain from stock, so the chain stays reproducible without the 357 patches.
 */
const PINNED = {
	version: "5.1.79",
	revision: 24,
	patches: {
		"omo-5.1.79-rpc-port.patch": "5c21f1264a9e4fee12cecad78f28caf34f4475cb5f9b2949c09d9a9a8cd42ca1",
		"omo-5.1.79-compaction-port.patch": "ae15b9e5b86b5845c5141d02478e6e4344b914a22248486998fbf227b7522d70",
		"omo-5.1.79-provider-port.patch": "b4cfe7a08a29f3064b89ff643eceb543c4893747022f24dd11ad513c81a54f09",
		"omo-5.1.79-runtime-compat.patch": "6e5cefea387f5bf7edba27460da76f27c82fdc53afa31bb67e95ffbd5d5f760d",
		"omo-5.1.79-compaction-recovery.patch": "07b406a30fb4e40f6d61d9e505f0aecac5085eca257bce66d634fbb1427a9ea0",
		"omo-5.1.79-provider-failover.patch": "78a831f881925a299de2e4e500d55e827ba09311a8a210d9a50608baba4e4c1c",
		"omo-5.1.79-compaction-long-context.patch": "e409381866ec1b49dad54908b9e99840fb5dafa7cba353e9d5f0d0c8813eeddf",
		"omo-5.1.79-memory-receipts.patch": "7f41b39e98587fc41e422065ef1bec1f6d60ad78eed0cce28345e0d14d62433e",
		"omo-5.1.79-agent-tool-authority.patch": "34f47798fd3d6bde106fed2313fb7f6449888d2bed9be218abe5ad3d333c1bae",
		"omo-5.1.79-thinking-scope.patch": "107ee4b18882a1569bf970a2297121286917d2f802b5af249d37213966ef5829",
	} as Record<string, string>,
	chainFilesSha256: "8a76e40721d9f34924c40b3c68db01e5ee214e092855cb20b9280e9a4e8643bd",
	/** Patches the manifest lists after the two 357 patches (sha256 each), and the files only they add to the manifest. */
	later: {
		"omo-5.1.79-settle-order.patch": "1919a53e5d9fdb415211392689ac7f2d14526885a1b4d689c9cd068a35831a2e",
		"omo-5.1.79-restart-contract.patch": "827f7200e617e2dc8ef196fc90184a4ddb85fcf5e3cd485677dc50c60751c974",
		"omo-5.1.79-init-deep-advisor.patch": "97fa47314636c421272133d06b329db17a8b190ba5653096d71d443f029d42de",
		"omo-5.1.79-compile-cache-env.patch": "1b0da7e3049c2a05cfa64ac064d27b29e2147f829335fb8ad0ddccc8d3459c22",
		"omo-5.1.79-resume-release-barrier.patch": "80bc915115ad4a3131e51c8ddc860436419eeb10bbabca9a5451763f7be7ba15",
		"omo-5.1.79-account-hold-recheck.patch": "03ff265b936a354535133818f418efc1d8cb8b4b5150d451180221ca1504d02a",
		"omo-5.1.79-review-policy.patch": "60411f695e1f68c42754cf9cbb8efe058fdbddc0512f9ba2f7240c92e0a9cf84",
		"omo-5.1.79-git-guard-env.patch": "6e08717d33d18164d2a76ae7473728a40b5d272eed4aaa617c5fc9554bc042a8",
		"omo-5.1.79-required-question-safe-point.patch": "6d92a15717c8ca03c25eafadef11795b64aa48d53ba04c569557826063794f2e",
		"omo-5.1.79-session-held-reopen.patch": "07879f99a633e52e9ba14b0ec6513de698624b05d132af29f9baaa380eb16d8a",
		"omo-5.1.79-git-master-original.patch": "35032c2555e9eee715176ea4114268f57fcadbcd843e1fb98c1ebe93e3a0a834",
		// Revision 15: the agent isolation patches (todo 30, bug 522).
		"omo-5.1.79-agent-isolation-t02.patch": "cfbbb84e1acec85aa651f9a6041ee7aa3219b329c88b6f117c85498721d1ed17",
		"omo-5.1.79-agent-isolation-t03.patch": "dd466be6e313b06a3500f55cf9804c019b67b18432692ae872b4f7c147d03191",
		"omo-5.1.79-agent-isolation-t05.patch": "e92565fb3965cde9524358196c01a9d201a55665ea6bab6fe5706c0f6ddc52c2",
		"omo-5.1.79-agent-isolation-t07.patch": "750c46b50ebe2169a4d934b5383f86ca6e292826bfbe5040029dba53a14d93db",
		"omo-5.1.79-agent-isolation-t08.patch": "07f03f2630ac91d42ad2a0bb9d9bd4af0b2c4f11bf738f264076d290e4dd1d64",
		"omo-5.1.79-agent-isolation-t09.patch": "09ff2ebd6b54ce26bfa61ff9e70f4e68b0eac219b88847b37b3d02daeca8bf78",
		"omo-5.1.79-agent-isolation-t11.patch": "76239f84afdb8cd80f14f1c854e5b25fdad89f7ca470bb7e76de797c153c4456",
		"omo-5.1.79-agent-isolation-t10.patch": "6adf4a7b8bab7786ce10f2bf71c3c08db766b95c120bcab6a8a080ea5971895f",
		"omo-5.1.79-agent-isolation-t13.patch": "2fb42d32a8d70548a3527d19c7bffcba6a797d1be9ed6a8b9f12db1335417a10",
		"omo-5.1.79-agent-isolation-t12.patch": "3ae8777fa0baa694687b87c970a451094d4e9e92d3e9048dd057f9119fb6e0a2",
		"omo-5.1.79-agent-isolation-t14.patch": "6b181dc4a7c8d17d01545ceef57954b7fda1f72f4f32cd7c05a8df6be34665d1",
		"omo-5.1.79-agent-isolation-t15.patch": "ea524596081771f293705f3f8e3e0450653ad2f81b9666681da8be27ae343d35",
		"omo-5.1.79-agent-isolation-t16.patch": "4ca6bbd08f8e0aea270a525a3017bceb6d7b4a42556750a0ec08dc7fdef491ca",
		"omo-5.1.79-agent-isolation-t17.patch": "2f4645c860725efd0a1d0fe0dd6c5b2dc78dbaf5216eaf7ddfce94c514563acb",
		"omo-5.1.79-agent-isolation-t18.patch": "468e6e631b64f2a6f582e7ccbfa5d4a5145ee2d18b1517ed92f88d9d77ff7ba1",
		"omo-5.1.79-agent-isolation-t19.patch": "41954ff5ccd0cd5fbf600620550abe4c07d7af4a300f196d2a82ca662d2337c5",
		"omo-5.1.79-rpc-login.patch": "acc006d03e00f905f0184f34c42b8d65ad777223d53fd53efea7d201c2144eb0",
		"omo-5.1.79-detached-child-answer.patch": "6b9f008aba534c50e1b1e8f29df61b508aa3eb4bd6afc136f8d2b8737ec5f9d7",
		"omo-5.1.79-fallback-restore.patch": "3a0d320345c06008782b254477a7df493fb2b9e0ef50c4b5be63c26ea63103fa",
		"omo-5.1.79-opus-5-6.patch": "38bcf48b720ce71082de1205658c883a03dfa3f2be7c7a51a9242a6d7c3571c7",
		"omo-5.1.79-sonnet-5-6.patch": "e19160d214c7774d10a966ee47f118fc422fb0dd89b86526ceb09849f785180a",
		"omo-5.1.79-cli-login-url.patch": "3d3098b1dcef7f659a0e7c92650682322d662b93a8ab3546ddaf84b2291b4e5a",
		"omo-5.1.79-extra-usage-release.patch": "b63298974d0a9e4cf2e984eff9ee8c0bd57e664e6a70bf17ea87a1d647643414",
		"omo-5.1.79-category-models.patch": "711ff35a5d218d10cc3dc4ad3675f8a946fc414fd7af3f2d99b8abdf3dc5c0e2",
		"omo-5.1.79-table-model-missing.patch": "d73b39369ba69947abcb86f1ca4cc6960bbc8c942490ac3a6b4a91ebcefa4bd3",
		"omo-5.1.79-child-engine.patch": "ea5061abccfcd5959b44f3ab891dbd74e15a02bb95b9ed2b1d2757afd16dfe94",
		"omo-5.1.79-update-background.patch": "8dfa9c8aea7bccd2dad2ddb7b9624c1d2bc0799e7c20e0569d4e28900e565ea3",
		"omo-5.1.79-run-resume-repeat.patch": "8ea08488d529ae21d0293a5846ec15afeb5dbba3fa533681f51023352b072b7d",
		"omo-5.1.79-command-keeper.patch": "5d349261abf8ae07b90339f6f92193ae0c6d41d7fd9f019ef1856f496b95f7c2",
		"omo-5.1.79-task-send-lane.patch": "4b4638027cd9d0285fb31dffe717856e1bbf1e87d146876f085d3beed30ae97b",
		"omo-5.1.79-one-binding.patch": "fd2b9b9eb5bd097c06a130c6bae1c528abbc2aceb48369cecaea92e637fc6bde",
	} as Record<string, string>,
	// Revision 8 prepends these two file entries; its patch still runs last.
	reviewFiles: [
		"node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/parsers.js",
		"node_modules/omo-ai/plugin/extensions/omo-task.js",
	],
	laterFiles: ["modes/rpc/host-handover-reopen.js", "modes/rpc/session-router-residency.js", "modes/rpc/host-gc.js", "modes/rpc/host-daemon-env.js",
		"core/engine-turn-hold.js", "core/extensions/builtin/ask-user/registry.js", "core/turn-deadline.js",
		"modes/rpc/session-drain.js", "modes/rpc/session-router-occupancy.js"],
	/**
	 * Revision 15: the files only the agent isolation patches add (paths under node_modules; some are outside senpi/dist).
	 * Revision 19 appends the file the rpc-login patch (after the isolation patches) adds.
	 */
	isolationFiles: [
		"@code-yeongyu/senpi/dist/modes/rpc/host-capabilities.js", "@code-yeongyu/senpi/dist/main.js", "@code-yeongyu/senpi/dist/core/skill-access.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/skills.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/index.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/skill-reveal.js", "@code-yeongyu/senpi/dist/core/tools/bash.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/spawn.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/monitor.js", "@code-yeongyu/senpi-codemode/src/tool/run-eval-cell.ts",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/webfetch/webfetch/fetcher.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/webfetch/webfetch/tool.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/websearch/websearch/search.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/websearch/websearch/tool.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/resources.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/tools.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/options.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/tools.d.ts", "@code-yeongyu/senpi/dist/core/extensions/builtin/openai-image-gen/index.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/openai-image-gen/externalize.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/imagegen/state.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/imagegen/tool.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-bash/index.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/tool-search/native-search.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/openai-web-search/index.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-web-search/index.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/websearch/index.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/tool-search/index.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/cache-keepalive/index.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/expose/call.js", "omo-ai/plugin/runtime/lsp-daemon/dist/cli.js", "omo-ai/plugin/runtime/ast-grep-mcp/cli.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch-metadata.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/context.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash-output.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash-input.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/bash-resize.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/kill-bash.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/tools/monitor-rpc.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/monitor-permission.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/restore-handlers.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/restore-session.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/extension.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/look-at/image-input.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/look-at/runner.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/video-in/index.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/imagegen/reference-images.js",
		"@code-yeongyu/senpi/dist/extensions/html-render/images.js", "@code-yeongyu/senpi/dist/extensions/html-render/tool.js", "@code-yeongyu/senpi/dist/host-tools.js",
		"@code-yeongyu/senpi/dist/core/runtime/bootstrap.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/relocate-session/index.js",
		"omo-ai/plugin/extensions/omo-thread-client.js", "omo-ai/plugin/extensions/gateway-store-worker.mjs",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/goal/index.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/goal/tool-registration.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/goal/lifecycle-helpers.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/goal/direct-input-lifecycle.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/schedule/live-delivery.js", "@code-yeongyu/senpi/dist/core/run-background-jobs.js",
		"@code-yeongyu/senpi/dist/modes/rpc/session-control-actions-data.js", "@code-yeongyu/senpi/dist/modes/rpc/method-classes-schema-session.js",
		"@code-yeongyu/senpi/dist/modes/rpc/pause-command-validation.js", "@code-yeongyu/senpi-codemode/src/index.ts",
		"@code-yeongyu/senpi/dist/modes/rpc/automatic-input-gate.js", "@code-yeongyu/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/types.ts",
		"@code-yeongyu/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/protocol.ts",
		"@code-yeongyu/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts",
		"@code-yeongyu/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/worker.ts", "@code-yeongyu/senpi-codemode/src/kernels/sandbox/sandbox-cell.ts",
		// Revision 16 (F1-r4): the t17 patch admits /loop ticks too.
		"@code-yeongyu/senpi/dist/core/extensions/builtin/loop/index.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/loop/scheduler.js",
		// Revision 19 (bugs 617, 618): the rpc-login patch adds login-prompts.js.
		"@code-yeongyu/senpi/dist/modes/rpc/login-prompts.js",
		// Revision 21 (bug 641): the fallback-restore patch adds credential-recovery.js.
		"@code-yeongyu/senpi/dist/core/retry-fallback/credential-recovery.js",
		// Revision 22 (Claude Opus 5.6): the opus-5-6 patch adds the catalog, the prompt matcher, the fallback chains and the
		// forced tool choice rule.
		"@earendil-works/pi-ai/dist/providers/data/anthropic.json", "@code-yeongyu/senpi/dist/core/retry-fallback/settings.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/prompt-preset/matchers.js", "@earendil-works/pi-ai/dist/utils/prompt-cache-ttl.js",
		// Revision 23 (bug 677): the cli-login-url patch adds claude-cli-auth.js.
		"@code-yeongyu/senpi/dist/core/extensions/builtin/anthropic-subscription/claude-cli-auth.js",
		// Revision 23 (bug 678): the extra-usage-release patch adds five subscription-limits files.
		"@code-yeongyu/senpi/dist/core/subscription-limits/usage-endpoints.js", "@code-yeongyu/senpi/dist/core/subscription-limits/usage-poller.js",
		"@code-yeongyu/senpi/dist/core/subscription-limits/usage-cache.js", "@code-yeongyu/senpi/dist/core/subscription-limits/limit-store.js",
		"@code-yeongyu/senpi/dist/core/subscription-limits/usage-capacity.js",
		// Revision 23 (improvement 687): the category-models patch adds the memory palace and the `omo doctor --models` runtime, the
		// table-model-missing patch the three files that carry a session's fallback policy, the child-engine patch the launcher's environment.
		"omo-ai/plugin/extensions/omo-memory-palace.js", "omo-ai/plugin/runtime/category-coverage/index.js",
		"@code-yeongyu/senpi/dist/core/agent-session-runtime.js", "@code-yeongyu/senpi/dist/modes/rpc/session-registry-types.js",
		"@code-yeongyu/senpi/dist/modes/rpc/method-classes-schema-fields.js", "omo-ai/bin/lib/engine-environment.js",
		// Revision 24 (bugs 704 and 448): the update-background, run-resume-repeat and command-keeper patches add these, in this order.
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/restore-digest.js", "@code-yeongyu/senpi/dist/core/lifecycle-session-binding.js",
		"@code-yeongyu/senpi/dist/modes/rpc/session-router-routing.js", "@code-yeongyu/senpi/dist/modes/rpc/method-classes-schema-host.js",
		"@code-yeongyu/senpi/dist/modes/rpc/method-classes.js", "@code-yeongyu/senpi/dist/modes/rpc/session-registry.js",
		"@code-yeongyu/senpi/dist/modes/rpc/worker-session-registry.js", "@code-yeongyu/senpi/dist/core/run-holds.js",
		"@code-yeongyu/senpi/dist/core/agent-abort-provenance.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/runtime-session.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/manager.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/session-bundle.js",
		"@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/restore.js", "@code-yeongyu/senpi/dist/core/extensions/builtin/terminal/terminal-manifest-parse.js",
		"@code-yeongyu/senpi/dist/core/session-spawn-attestation.js",
		// Revision 24, too (bug 711): the task-send-lane patch adds the client that carries a parent's steer to a sub task.
		"@code-yeongyu/senpi/dist/modes/rpc/rpc-client.js",
	],
};
/** The candidate folder the installer publishes for the pinned manifest (for example 5.1.79-zgw). */
const BUILD = engineBuildId(PIN, PINNED.revision);
const THINKING_SCOPE = `omo-${PIN}-thinking-scope.patch`;
const NEW_PATCHES = [PATCH, PAYLOAD_PATCH].map((path) => path.split("/").at(-1)!);
const LATER_PATCHES = Object.keys(PINNED.later);
const LATER_FILES = [...PINNED.laterFiles.map((path) => `node_modules/@code-yeongyu/senpi/dist/${path}`),
	...PINNED.isolationFiles.map((path) => `node_modules/${path}`)];
/** Moves `name` in a manifest patch list to the index `before` has, ahead of it. */
function moveBefore(patches: string[], name: string, before: string): void {
	patches.splice(patches.indexOf(name), 1);
	patches.splice(patches.indexOf(before), 0, name);
}
/** Files the 357 patches change that the chain does not list (all exist in the stock package). */
const NEW_FILES = [
	"compaction/deterministic-fallback.d.ts", "compaction/log.d.ts", "compaction/log.js", "compaction/resume-slice.d.ts",
	"compaction/resume-slice.js", "compaction/task-intent.d.ts", "../../lifecycle-delivery.js", "../../session-manager.d.ts",
	"../../session-manager.js", "../../../modes/rpc/client-admission-record.js", "../../../modes/rpc/client-admissions.js",
	"anthropic-subscription/session-stream.d.ts", "anthropic-subscription/session-stream.js", "compaction/openai-remote-convert.d.ts",
].map((path) => `node_modules/${join("@code-yeongyu/senpi/dist/core/extensions/builtin", path)}`);

export const results: { scenario: string; rejected: boolean; error: string; published: boolean; entries: string[] }[] = [];

function manifestOf(root: string): Manifest {
	return JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
}

/** Section targets of a patch (dist paths relative to node_modules) and whether any section creates a file. */
function targets(patch: string): { readonly paths: string[]; readonly creates: boolean } {
	return { paths: [...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((match) => match[1]!), creates: /^--- \/dev\/null$/m.test(patch) };
}

/** A sparse home holding the real stock bytes of every manifest file, the real patches and the real manifest. */
function sparseHome(root: string, stock: string) {
	const home = mkdtempSync(join(tmpdir(), "zgw357-package-"));
	const omo = join(home, "omo");
	const own = join(omo, PIN);
	const patches = join(home, "patches");
	const manifest = manifestOf(root);
	mkdirSync(patches, { recursive: true });
	for (const file of [...manifest.files.map((entry) => entry.path), "node_modules/omo-ai/bin/omo.js", "node_modules/omo-ai/plugin/LICENSE"]) {
		mkdirSync(dirname(join(own, file)), { recursive: true });
		cpSync(join(stock, file), join(own, file));
	}
	mkdirSync(join(own, "node_modules/.bin"), { recursive: true });
	symlinkSync("../omo-ai/bin/omo.js", join(own, "node_modules/.bin/omo"));
	for (const patch of manifest.patches) cpSync(join(root, PATCH_DIR, patch), join(patches, patch));
	const manifestPath = join(patches, MANIFEST.split("/").at(-1)!);
	writeFileSync(manifestPath, JSON.stringify(manifest));
	return { home, omo, own, patches, manifest, manifestPath, candidate: join(omo, BUILD), clean: () => rmSync(home, { recursive: true, force: true }) };
}

type Scenario = { readonly name: string; readonly expected: RegExp; readonly change: (f: ReturnType<typeof sparseHome>) => void };
const entry = (f: ReturnType<typeof sparseHome>, suffix: string) => {
	const found = f.manifest.files.find((file) => file.path.endsWith(suffix));
	if (!found) throw new Error(`package_fixture_entry_missing:${suffix}`);
	return found;
};
const SCENARIOS: readonly Scenario[] = [
	{ name: "the original patch before the thinking scope patch", expected: /patch_context_mismatch|patch_hunk_offset|engine_hash_mismatch/,
		change: (f) => { moveBefore(f.manifest.patches, NEW_PATCHES[0]!, THINKING_SCOPE); } },
	{ name: "the payload patch before the thinking scope patch", expected: /patch_context_mismatch|patch_hunk_offset|engine_hash_mismatch/,
		change: (f) => { moveBefore(f.manifest.patches, NEW_PATCHES[1]!, THINKING_SCOPE); } },
	{ name: "a wrong patched hash of a new file", expected: /^Error: engine_hash_mismatch:node_modules\/@code-yeongyu\/senpi\/dist\/core\/session-manager\.js$/,
		change: (f) => { entry(f, "/core/session-manager.js").patchedSha256 = "0".repeat(64); } },
	{ name: "a wrong pristine hash of a changed file", expected: /^Error: engine_hash_mismatch:node_modules\/@code-yeongyu\/senpi\/dist\/core\/extensions\/builtin\/compaction\/rejected-recovery\.js$/,
		change: (f) => { entry(f, "/compaction/rejected-recovery.js").originalSha256 = "f".repeat(64); } },
	{ name: "a manifest without a file the payload patch changes", expected: /^Error: engine_patch_unlisted:@code-yeongyu\/senpi\/dist\/core\/extensions\/builtin\/anthropic-subscription\/session-stream\.js$/,
		change: (f) => { f.manifest.files.splice(f.manifest.files.indexOf(entry(f, "/session-stream.js")), 1); } },
	{ name: "a stock tree without a file the original patch changes", expected: /^Error: engine_hash_mismatch:node_modules\/@code-yeongyu\/senpi\/dist\/core\/lifecycle-delivery\.js$/,
		change: (f) => { rmSync(join(f.own, entry(f, "/core/lifecycle-delivery.js").path)); } },
	// Revision 15: the agent isolation t09 patch edits core/sdk.js over the payload patch's bytes, so its context refuses first.
	{ name: "a manifest without the payload patch", expected: /^Error: patch_context_mismatch:@code-yeongyu\/senpi\/dist\/core\/sdk\.js$/,
		change: (f) => { f.manifest.patches.splice(f.manifest.patches.indexOf(NEW_PATCHES[1]!), 1); } },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "current candidate and runtime share exact patch bindings", async run({ installer, applyPatch, src, root }) {
		// Given the shipping manifest of the pin, the real patches and the engine under test (stock + candidate).
		strictEqual(PIN, PINNED.version, "the pin moved: update PINNED to the new manifest");
		const manifest = manifestOf(root);
		const { stock, candidate } = engineRoots();
		strictEqual(manifest.revision, PINNED.revision);
		strictEqual(manifest.candidate, `<zigmini home>/omo/${BUILD}`);
		strictEqual(candidate.endsWith(`/${BUILD}`), true);
		deepStrictEqual(manifest.patches, [...Object.keys(PINNED.patches), ...NEW_PATCHES, ...LATER_PATCHES]);
		// The chain stays reproducible: its patch bytes are the bound ones and replaying them from stock gives its entries.
		for (const [patch, digest] of Object.entries({ ...PINNED.patches, ...PINNED.later })) strictEqual(sha(readFileSync(join(root, PATCH_DIR, patch))), digest, patch);
		deepStrictEqual(manifest.files.slice(0, PINNED.reviewFiles.length).map((file) => file.path), PINNED.reviewFiles);
		const priorFiles = manifest.files.slice(PINNED.reviewFiles.length);
		const chainFiles = priorFiles.length - NEW_FILES.length - LATER_FILES.length;
		const texts = new Map<string, string>();
		const read = (path: string) => texts.get(path) ?? readFileSync(join(stock, "node_modules", path), "utf8");
		const replay = (patches: readonly string[]) => {
			for (const patch of patches) for (const [path, text] of applyPatch(readFileSync(join(root, PATCH_DIR, patch), "utf8"), read)) texts.set(path, text);
		};
		replay(Object.keys(PINNED.patches));
		const chain = priorFiles.slice(0, chainFiles).map((file) => {
			const text = texts.get(file.path.replace(/^node_modules\//, ""));
			return { ...file, patchedSha256: text === undefined ? file.originalSha256 : sha(text) };
		});
		strictEqual(sha(JSON.stringify(chain)), PINNED.chainFilesSha256);
		// When the two 357 patches are replayed, then every listed file equals its manifest hash, every target is listed,
		// every target exists in stock (no new-file diffs) and the 14 new entries come after the chain entries.
		replay(NEW_PATCHES);
		const listed = new Map(manifest.files.map((file) => [file.path, file]));
		// The two patches change disjoint files, so their relative order cannot change bytes; every other order is refused below.
		const [core, payload] = NEW_PATCHES.map((patch) => targets(readFileSync(join(root, PATCH_DIR, patch), "utf8")).paths);
		deepStrictEqual(core!.filter((path) => payload!.includes(path)), []);
		strictEqual(listed.size, manifest.files.length);
		deepStrictEqual(priorFiles.slice(chainFiles, chainFiles + NEW_FILES.length).map((file) => file.path), NEW_FILES);
		deepStrictEqual(priorFiles.slice(chainFiles + NEW_FILES.length).map((file) => file.path), LATER_FILES);
		// The later patches (settle-order, restart-contract) replay last; files they change are bound by the full replay below.
		const laterTargets = new Set(LATER_PATCHES.flatMap((patch) => targets(readFileSync(join(root, PATCH_DIR, patch), "utf8")).paths));
		replay(LATER_PATCHES);
		for (const patch of NEW_PATCHES) {
			const { paths, creates } = targets(readFileSync(join(root, PATCH_DIR, patch), "utf8"));
			strictEqual(creates, false, patch);
			ok(paths.length > 0, patch);
			for (const path of paths) {
				ok(listed.has(`node_modules/${path}`), `unlisted ${path}`);
				ok(existsSync(join(stock, "node_modules", path)), `stock ${path}`);
			}
		}
		for (const file of manifest.files) {
			const text = texts.get(file.path.replace(/^node_modules\//, ""));
			strictEqual(text === undefined ? file.originalSha256 : sha(text), file.patchedSha256, file.path);
		}
		// The candidate the suites run on carries exactly these bytes, and the stock its pristine bytes.
		installer.verifyHashes(stock, manifest, "originalSha256");
		installer.verifyHashes(candidate, manifest, "patchedSha256");
		// The lab loader (the unit guards' engine) gives the same bytes for every file the two patches change.
		const { patched } = await patchedTexts(src, root, [PATCH, PAYLOAD_PATCH]);
		for (const [path, text] of patched) {
			if (laterTargets.has(path)) continue;
			strictEqual(sha(text), listed.get(`node_modules/${path}`)?.patchedSha256, `lab ${path}`);
		}
		// And the installer publishes the same candidate from the real stock bytes.
		const f = sparseHome(root, stock);
		try {
			strictEqual(installer.buildPatched(PIN, f.omo, f.patches), BUILD);
			installer.verifyHashes(f.candidate, manifest, "patchedSha256");
			deepStrictEqual(readdirSync(f.omo).sort(), [PIN, BUILD]);
		} finally { f.clean(); }
	} },
	...SCENARIOS.map((scenario): Guard<Modules> => ({
		name: `wrong manifest order bytes or launcher is rejected before runtime: ${scenario.name}`,
		run({ installer, root }) {
			// Given one defect in a sparse copy of the real stock and patches (the shipping files are not changed).
			const f = sparseHome(root, engineRoots().stock);
			try {
				scenario.change(f);
				writeFileSync(f.manifestPath, JSON.stringify(f.manifest));
				// When the real installer is asked to publish, then it refuses before any candidate or partial folder exists,
				// so there is no executable to launch and no provider call can follow.
				let error = "";
				throws(() => {
					try { installer.buildPatched(PIN, f.omo, f.patches); } catch (caught) { error = String(caught); throw caught; }
				}, scenario.expected);
				const entries = readdirSync(f.omo);
				deepStrictEqual(entries, [PIN]);
				strictEqual(existsSync(f.candidate), false);
				results.push({ scenario: scenario.name, rejected: true, error: error.replace(/^Error: /, ""), published: false, entries });
			} finally { f.clean(); }
		},
	})),
];

export async function load(src: string, root: string): Promise<Modules> {
	return { installer: await import(join(src, "engine/install.ts")), applyPatch: (await import(join(src, "engine/apply-patch.ts"))).applyPatch, src, root };
}
