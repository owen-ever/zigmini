import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { q03CredentialWritten } from "../fixtures/attachments/runtime/live-q03-secret.ts";
import { runConfiguredQ03 } from "../fixtures/attachments/runtime/live-q03.ts";
import { ledger } from "../fixtures/attachments/runtime/world.ts";

// Passes the host-network interlock; these runs fail before any request is sent.
const refuseNetwork = async (): Promise<Response> => { throw new Error("q03_offline_network_refused"); };

test("Q03 detects a credential written across scan chunks", () => {
	const home = homedir();
	const root = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-secret-")));
	try {
		writeFileSync(join(root, "output"), "aaaasynthetic-markerbbbb");
		expect(q03CredentialWritten(root, "synthetic-marker", 8)).toBe(true);
		expect(q03CredentialWritten(root, "different-marker", 8)).toBe(false);
		expect(q03CredentialWritten(root, ["different-marker", "synthetic-marker"], 8)).toBe(true);
	} finally { renameSync(root, join(home, ".Trash", `${basename(root)}-${Date.now()}`)); }
});

test("Q03 credential scan does not follow links outside the owned root", () => {
	const home = homedir();
	const root = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-secret-")));
	const other = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-secret-other-")));
	try {
		writeFileSync(join(other, "outside"), "synthetic-marker");
		symlinkSync(join(other, "outside"), join(root, "link"));
		expect(q03CredentialWritten(root, "synthetic-marker", 8)).toBe(false);
	} finally {
		renameSync(root, join(home, ".Trash", `${basename(root)}-${Date.now()}`));
		renameSync(other, join(home, ".Trash", `${basename(other)}-${Date.now()}`));
	}
});

test("Q03 retains the owned root when its credential was written", async () => {
	const home = homedir();
	const root = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-credential-written-")));
	const candidate = join(root, "candidate");
	const authPath = join(root, "auth");
	const mark = ledger.resources.length;
	mkdirSync(candidate);
	writeFileSync(join(candidate, "leak"), "synthetic-refresh");
	writeFileSync(authPath, JSON.stringify({ "anthropic-subscription": {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4_102_444_800_000,
		accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: Date.now() + 3_600_000 }],
	} }));
	try {
		await expect(runConfiguredQ03({ candidateRoot: candidate, authPath, offlineTransport: refuseNetwork }))
			.rejects.toMatchObject({ code: "credential_written" });
		const owned = ledger.resources.slice(mark).find((resource) => resource.kind === "q03-root");
		expect(owned?.state).toBe("retained-credential-written");
	} finally {
		const owned = ledger.resources.slice(mark).find((resource) => resource.kind === "q03-root");
		if (owned?.path && owned.state.startsWith("retained")) {
			const path = realpathSync(owned.path);
			renameSync(path, join(home, ".Trash", `${basename(path)}-${Date.now()}`));
		}
		renameSync(root, join(home, ".Trash", `${basename(root)}-${Date.now()}`));
	}
});

test("Q03 records cleanup of its owned root after an unsuccessful run", async () => {
	const home = homedir();
	const root = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-cleanup-record-")));
	const candidate = join(root, "candidate");
	const authPath = join(root, "auth");
	const cliDir = join(candidate, "node_modules/@code-yeongyu/senpi/dist");
	const mark = ledger.resources.length;
	mkdirSync(cliDir, { recursive: true });
	writeFileSync(join(cliDir, "cli.js"), "");
	writeFileSync(authPath, JSON.stringify({ "anthropic-subscription": {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4_102_444_800_000,
		accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: Date.now() + 3_600_000 }],
	} }));
	try {
		await expect(runConfiguredQ03({ candidateRoot: candidate, authPath, offlineTransport: refuseNetwork })).rejects.toBeDefined();
		const owned = ledger.resources.slice(mark).filter((resource) => resource.kind === "q03-root");
		expect(owned).toHaveLength(1);
		expect(owned[0]?.state).toBe("trashed");
	} finally { renameSync(root, join(home, ".Trash", `${basename(root)}-${Date.now()}`)); }
}, 40_000);
