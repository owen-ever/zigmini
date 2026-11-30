import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

let scaffold: { readonly head: string; readonly config: string } | undefined;

// Only the empty Git layout is shared. Each guard imports its own archive and
// gets its own refs and object store in the directory its caller cleans up.
export function seedArchiveRepo(dir: string, archive: Uint8Array): string {
	const gitDir = join(dir, ".git");
	const head = join(gitDir, "HEAD");
	const config = join(gitDir, "config");
	const env = { ...process.env, HOME: dir, GIT_MASTER: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
	if (scaffold === undefined) {
		execFileSync("git", ["-C", dir, "init", "-q", "-b", "dev", "--template="], { env });
		scaffold = { head: readFileSync(head, "utf8"), config: readFileSync(config, "utf8") };
	} else {
		mkdirSync(join(gitDir, "objects"), { recursive: true });
		mkdirSync(join(gitDir, "refs"));
		writeFileSync(head, scaffold.head);
		writeFileSync(config, scaffold.config);
	}

	const email = ["fixture", "example.invalid"].join("@");
	execFileSync("git", ["-C", dir, "fast-import", "--quiet"], {
		env,
		input: Buffer.concat([
			Buffer.from(`commit refs/heads/dev\ncommitter Fixture <${email}> 946684800 +0000\ndata 7\nfixture\nM 100644 inline fixture.zip\ndata ${archive.byteLength}\n`),
			archive,
			Buffer.from("\n\ndone\n"),
		]),
	});
	return gitDir;
}
