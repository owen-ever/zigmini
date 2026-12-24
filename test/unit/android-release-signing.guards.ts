import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Todo 21 guards for the Android release signing setup: `android/build.sh release` (shell) and the release signing
 * block in `android/app/build.gradle.kts` (checked as text, because Gradle is too heavy for a unit test).
 * Each shell guard copies the given build.sh into a temporary android/ directory and puts a fake `docker` first on
 * PATH. The fake logs every call, creates the release APK when it sees `assembleRelease`, and answers `apksigner`.
 */
export interface Files {
	readonly script: string;
	readonly gradle: string;
}

export interface Guard {
	readonly name: string;
	readonly run: (files: Files) => Promise<void>;
}

export const REPO_FILES: Files = {
	script: join(import.meta.dir, "../../android/build.sh"),
	gradle: join(import.meta.dir, "../../android/app/build.gradle.kts"),
};

/** Regions the mutation test changes: [file key, first line prefix (inclusive), last line prefix (exclusive)]. */
export const MUTATION_REGIONS: readonly { readonly file: "script" | "gradle"; readonly from: string; readonly to: string }[] = [
	{ file: "script", from: "release)", to: "test)" },
	{ file: "script", from: "DOCKER_EXTRA=()", to: "\t\t-v \"$HERE\":/work" },
	{ file: "gradle", from: "// release-signing begin", to: "// release-signing end" },
	{ file: "gradle", from: "    signingConfigs {", to: "    buildFeatures {" },
];

const NAMES = [
	"ZIGMINI_ANDROID_KEYSTORE",
	"ZIGMINI_ANDROID_KEY_ALIAS",
	"ZIGMINI_ANDROID_STORE_PASSWORD_FILE",
	"ZIGMINI_ANDROID_KEY_PASSWORD_FILE",
] as const;

const FAKE_DOCKER = `#!/bin/sh
[ "$1" = info ] && exit 0
[ "$1" = image ] && { echo fake-image-id; exit 0; }
[ "$1" = ps ] && exit 0
echo "docker $*" >>"$FAKE_DIR/docker.log"
case "$*" in
*assembleRelease*)
	[ -n "$FAKE_GRADLE_FAIL" ] && { echo "FAILURE: Build failed" >&2; exit 1; }
	mkdir -p "$FAKE_DIR/android/app/build/outputs/apk/release"
	printf 'fake-apk' >"$FAKE_DIR/android/app/build/outputs/apk/release/app-release.apk"
	;;
*apksigner*) echo "Signer #1 certificate SHA-256 digest: 0123abcd" ;;
esac
exit 0
`;

interface Sandbox {
	readonly dir: string;
	readonly secret: string;
	readonly keystore: string;
	readonly storePass: string;
	readonly keyPass: string;
	readonly env: Record<string, string>;
	run(extra?: Record<string, string | undefined>, command?: string): Promise<{ code: number; stdout: string; stderr: string }>;
	dockerLog(): string[];
	cleanup(): void;
}

function sandbox(script: string): Sandbox {
	const dir = mkdtempSync(join(tmpdir(), "zgw-release-sign-"));
	mkdirSync(join(dir, "android"));
	mkdirSync(join(dir, "bin"));
	copyFileSync(script, join(dir, "android/build.sh"));
	chmodSync(join(dir, "android/build.sh"), 0o755);
	writeFileSync(join(dir, "bin/docker"), FAKE_DOCKER);
	chmodSync(join(dir, "bin/docker"), 0o755);
	const secret = `pw-${crypto.randomUUID()}`;
	const keystore = join(dir, "release.keystore");
	const storePass = join(dir, "store.pass");
	const keyPass = join(dir, "key.pass");
	writeFileSync(keystore, "not-a-real-keystore");
	writeFileSync(storePass, `${secret}\n`);
	writeFileSync(keyPass, `${secret}\n`);
	const env = {
		ZIGMINI_ANDROID_KEYSTORE: keystore,
		ZIGMINI_ANDROID_KEY_ALIAS: "alias-x",
		ZIGMINI_ANDROID_STORE_PASSWORD_FILE: storePass,
		ZIGMINI_ANDROID_KEY_PASSWORD_FILE: keyPass,
	};
	return {
		dir, secret, keystore, storePass, keyPass, env,
		async run(extra = {}, command = "release") {
			const base: Record<string, string | undefined> = { ...process.env };
			for (const name of NAMES) delete base[name];
			const proc = Bun.spawn(["bash", join(dir, "android/build.sh"), command], {
				env: { ...base, PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE_DIR: dir, ZGW_ANDROID_LOCK: join(dir, "gradle.lock"),
					ZGW_ANDROID_LOCK_TIMEOUT: "20", ZGW_HEAVY_SLOTS: "off", ...extra } as Record<string, string>,
				stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
			return { code, stdout, stderr };
		},
		dockerLog: () => (existsSync(join(dir, "docker.log")) ? readFileSync(join(dir, "docker.log"), "utf8").trim().split("\n") : []),
		cleanup: () => rmSync(dir, { recursive: true, force: true }),
	};
}

function check(condition: boolean, message: string): void {
	if (!condition) throw new Error(message);
}

async function withSandbox(files: Files, body: (box: Sandbox) => Promise<void>): Promise<void> {
	const box = sandbox(files.script);
	try {
		await body(box);
	} finally {
		box.cleanup();
	}
}

const gradleText = (files: Files) => readFileSync(files.gradle, "utf8");

export const GUARDS: readonly Guard[] = [
	{
		name: "release without any signing variable exits 1 and never starts a container",
		run: (files) => withSandbox(files, async (box) => {
			const result = await box.run();
			check(result.code === 1, `exit ${result.code}`);
			check(result.stderr.includes("ZIGMINI_ANDROID_KEYSTORE"), "message does not name the first missing variable");
			check(box.dockerLog().length === 0, "docker ran");
			check(!existsSync(join(box.dir, "android/dist/zigmini.apk")), "apk written");
		}),
	},
	{
		name: "release with exactly one variable missing exits 1 naming it, for each of the four variables",
		run: (files) => withSandbox(files, async (box) => {
			for (const missing of NAMES) {
				const env = { ...box.env, [missing]: "" };
				const result = await box.run(env);
				check(result.code === 1, `${missing}: exit ${result.code}`);
				check(result.stderr.includes(missing), `${missing}: message does not name it`);
				check(box.dockerLog().length === 0, `${missing}: docker ran`);
			}
		}),
	},
	{
		name: "release with a password file that does not exist exits 1 without a container",
		run: (files) => withSandbox(files, async (box) => {
			for (const name of ["ZIGMINI_ANDROID_STORE_PASSWORD_FILE", "ZIGMINI_ANDROID_KEY_PASSWORD_FILE"]) {
				const result = await box.run({ ...box.env, [name]: join(box.dir, "missing.pass") });
				check(result.code === 1, `${name}: exit ${result.code}`);
				check(result.stderr.includes(name), `${name}: message does not name it`);
			}
			const noKey = await box.run({ ...box.env, ZIGMINI_ANDROID_KEYSTORE: join(box.dir, "missing.keystore") });
			check(noKey.code === 1, `missing keystore: exit ${noKey.code}`);
			const noSlash = await box.run({ ...box.env, ZIGMINI_ANDROID_KEYSTORE: "volume:nofile" });
			check(noSlash.code === 1, `volume without a file name: exit ${noSlash.code}`);
			check(box.dockerLog().length === 0, "docker ran");
		}),
	},
	{
		name: "release mounts the keystore and both password files read-only and hands the container only container paths",
		run: (files) => withSandbox(files, async (box) => {
			const result = await box.run(box.env);
			check(result.code === 0, `exit ${result.code}: ${result.stderr}`);
			const gradle = box.dockerLog().find((line) => line.includes("assembleRelease"));
			check(gradle !== undefined, "no assembleRelease call");
			check(gradle!.includes(`-v ${box.keystore}:/signing/release.keystore:ro`), "keystore not mounted read-only");
			check(gradle!.includes(`-v ${box.storePass}:/signing/store.pass:ro`), "store password file not mounted read-only");
			check(gradle!.includes(`-v ${box.keyPass}:/signing/key.pass:ro`), "key password file not mounted read-only");
			check(gradle!.includes("-e ZIGMINI_ANDROID_KEYSTORE=/signing/release.keystore"), "keystore env is not the container path");
			check(gradle!.includes("-e ZIGMINI_ANDROID_KEY_ALIAS=alias-x"), "alias env missing");
			check(gradle!.includes("-e ZIGMINI_ANDROID_STORE_PASSWORD_FILE=/signing/store.pass"), "store password env is not the container path");
			check(gradle!.includes("-e ZIGMINI_ANDROID_KEY_PASSWORD_FILE=/signing/key.pass"), "key password env is not the container path");
		}),
	},
	{
		name: "release copies the APK to dist/zigmini.apk, prints its sha256 and runs apksigner verify --print-certs without the signing mounts",
		run: (files) => withSandbox(files, async (box) => {
			const result = await box.run(box.env);
			check(result.code === 0, `exit ${result.code}: ${result.stderr}`);
			const apk = join(box.dir, "android/dist/zigmini.apk");
			check(existsSync(apk) && readFileSync(apk, "utf8") === "fake-apk", "dist/zigmini.apk missing or wrong");
			const sha = new Bun.CryptoHasher("sha256").update("fake-apk").digest("hex");
			check(result.stdout.includes(`${sha}  `) && result.stdout.includes("zigmini.apk"), "sha256 line missing");
			const sign = box.dockerLog().find((line) => line.includes("apksigner"));
			check(sign !== undefined, "apksigner not run");
			check(sign!.endsWith(" /opt/android-sdk/build-tools/35.0.0/apksigner verify --print-certs /work/dist/zigmini.apk"), "apksigner path or arguments wrong");
			check(!sign!.includes("/signing/"), "signing mounts leaked into the apksigner container");
			check(result.stdout.includes("certificate SHA-256 digest"), "certificate digest not printed");
		}),
	},
	{
		name: "an exported DOCKER_EXTRA never reaches a docker call of the release build",
		run: (files) => withSandbox(files, async (box) => {
			const result = await box.run({ ...box.env, DOCKER_EXTRA: "-v /:/inherited-host" });
			check(result.code === 0, `exit ${result.code}: ${result.stderr}`);
			const tested = await box.run({ DOCKER_EXTRA: "-v /:/inherited-host" }, "test");
			check(tested.code === 0, `test exit ${tested.code}: ${tested.stderr}`);
			const log = box.dockerLog();
			check(log.some((line) => line.includes("assembleRelease")), "no assembleRelease call");
			check(log.some((line) => line.includes(":app:testDebugUnitTest")), "no test call");
			check(!log.some((line) => line.includes("inherited-host")), "inherited DOCKER_EXTRA reached a docker call");
		}),
	},
	{
		name: "release never writes a password into docker arguments, output or the dist folder",
		run: (files) => withSandbox(files, async (box) => {
			const result = await box.run(box.env);
			check(result.code === 0, `exit ${result.code}`);
			const seen = [box.dockerLog().join("\n"), result.stdout, result.stderr].join("\n");
			check(!seen.includes(box.secret), "password text appeared");
		}),
	},
	{
		name: "release accepts keystore volume:<volume>/<file> and mounts that volume read-only",
		run: (files) => withSandbox(files, async (box) => {
			const result = await box.run({ ...box.env, ZIGMINI_ANDROID_KEYSTORE: "volume:zigmini-android-home/debug.keystore" });
			check(result.code === 0, `exit ${result.code}: ${result.stderr}`);
			const gradle = box.dockerLog().find((line) => line.includes("assembleRelease"));
			check(gradle !== undefined, "no assembleRelease call");
			check(gradle!.includes("-v zigmini-android-home:/signing/keystore-volume:ro"), "volume not mounted read-only");
			check(gradle!.includes("-e ZIGMINI_ANDROID_KEYSTORE=/signing/keystore-volume/debug.keystore"), "volume keystore path wrong");
		}),
	},
	{
		name: "a failing Gradle release build fails the command, leaves no dist APK and skips apksigner",
		run: (files) => withSandbox(files, async (box) => {
			const result = await box.run({ ...box.env, FAKE_GRADLE_FAIL: "1" });
			check(result.code !== 0, "exit 0 on a failed build");
			check(!existsSync(join(box.dir, "android/dist/zigmini.apk")), "apk written after a failed build");
			check(!box.dockerLog().some((line) => line.includes("apksigner")), "apksigner ran after a failed build");
			check(!result.stdout.includes("certificate SHA-256 digest"), "success output after a failed build");
		}),
	},
	{
		name: "build.gradle.kts reads exactly the four signing variables and treats an empty value as missing",
		run: async (files) => {
			const text = gradleText(files);
			const list = NAMES.map((name) => `\\s*"${name}",`).join("");
			check(new RegExp(`val signingEnvNames = listOf\\(${list}\\s*\\)`).test(text), "variable list is not exactly the four names");
			for (const name of NAMES) check(text.includes(`getValue("${name}")`), `${name} not used`);
			check(text.includes("System.getenv(it).orEmpty()"), "variables are not read from the environment");
			check(text.includes("filterValues { it.isEmpty() }"), "empty values are not treated as missing");
			check(!/getByName\("debug"\)/.test(text) && !/signingConfigs\.debug/.test(text), "debug signing referenced");
		},
	},
	{
		name: "build.gradle.kts fails a release task when a variable is missing, naming the variables",
		run: async (files) => {
			const text = gradleText(files);
			check(text.includes("gradle.taskGraph.whenReady"), "no task graph check");
			check(text.includes('"^(assemble|bundle|package|sign)Release$"'), "release task pattern missing or not anchored");
			check(text.includes('allTasks.any { it.project == project && Regex("^(assemble|bundle|package|sign)Release$").containsMatchIn(it.name) }'), "release task detection wrong");
			check(text.includes("releaseTask && signingMissing.isNotEmpty()"), "check is not conditional on a release task and a missing variable");
			check(/throw GradleException\("[^"]*\$\{signingMissing\.joinToString\(", "\)\}"\)/.test(text), "exception does not name the missing variables");
		},
	},
	{
		name: "build.gradle.kts signs the release build type with the release config built from the variables and password files",
		run: async (files) => {
			const text = gradleText(files);
			check(/buildTypes\s*\{\s*release\s*\{\s*signingConfig = signingConfigs\.getByName\("release"\)/.test(text), "release build type does not use the release config");
			check(text.includes('create("release")') && text.includes("if (signingMissing.isEmpty())"), "release config not guarded by the variables");
			check(text.includes('storeFile = file(signingEnv.getValue("ZIGMINI_ANDROID_KEYSTORE"))'), "storeFile wrong");
			check(text.includes('keyAlias = signingEnv.getValue("ZIGMINI_ANDROID_KEY_ALIAS")'), "keyAlias wrong");
			check(text.includes('storePassword = File(signingEnv.getValue("ZIGMINI_ANDROID_STORE_PASSWORD_FILE")).readText().trim()'), "store password not read from its file");
			check(text.includes('keyPassword = File(signingEnv.getValue("ZIGMINI_ANDROID_KEY_PASSWORD_FILE")).readText().trim()'), "key password not read from its file");
		},
	},
];
