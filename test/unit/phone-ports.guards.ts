import { deepStrictEqual, notStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { createHash, createPrivateKey, X509Certificate } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as TlsModule from "../../src/app-tls.ts";
import type * as PortsModule from "../../src/phone-ports.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards of the encrypted home Wi-Fi connection: the identity of the computer, and which phone ports are open.
// They take the modules as a parameter so the mutation run can execute them against a mutated copy of src/.

export type Modules = { tls: typeof TlsModule; ports: typeof PortsModule };

const LAN = { choice: "lan", url: "http://192.168.0.5:8701" } as const;
const TAILSCALE = { choice: "tailscale", url: "http://mac.example.com:8701" } as const;
const DOMAIN = { choice: "domain", url: "https://gw.example.com" } as const;

function withSecrets(run: (dir: string, file: string) => void): void {
	const root = mkdtempSync(join(tmpdir(), "zgw-app-tls-"));
	try {
		const dir = join(root, "secrets");
		run(dir, join(dir, "app-tls.json"));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

/**
 * Listeners that only record what happened to them; `fail` makes the next encrypted open throw, `answering` is what each still answers. The end
 * of the open connections comes after the answers: `ended` resolves with the next one.
 */
function recorder(m: Modules, start: PortsModule.PhonePorts, mayOpen?: () => boolean) {
	const events: string[] = [];
	const state = { wanted: start, fail: null as Error | null, answering: { plain: 0, encrypted: 0 } };
	let cut = Promise.withResolvers<string>();
	const ended = () => cut.promise;
	const listener = (name: PortsModule.PhonePort): PortsModule.PhoneListener => ({
		publish: (topic, text) => { events.push(`${name} publish ${topic} ${text}`); },
		stop: (all) => {
			if (!all) return events.push(`${name} stop`);
			cut.resolve(name);
			cut = Promise.withResolvers();
		},
		get pendingRequests() { return state.answering[name]; },
		url: new URL(name === "plain" ? "http://192.168.0.5:8701" : "https://192.168.0.5:8702"),
	});
	const owner = new m.ports.PhoneListeners({
		wanted: () => state.wanted,
		...(mayOpen === undefined ? {} : { mayOpen }),
		openPlain: () => { events.push("plain open"); return listener("plain"); },
		openEncrypted: () => {
			if (state.fail) throw state.fail;
			events.push("encrypted open");
			return listener("encrypted");
		},
	});
	return { events, state, owner, ended };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "every access method opens the phone ports the contract names", run: ({ ports }) => {
		const open = (access: PortsModule.SavedAccess, encryptedPhone: boolean, platform: NodeJS.Platform) => {
			const { plain, encrypted } = ports.phonePorts({ appPort: 8701, access, encryptedPhone, platform });
			return `${plain ? "plain" : "-"} ${encrypted ? "encrypted" : "-"}`;
		};
		for (const platform of ["darwin", "win32"] as const) {
			for (const access of [DOMAIN, TAILSCALE, "invalid"] as const) {
				strictEqual(open(access, false, platform), "plain -", JSON.stringify([access, platform]));
				strictEqual(open(access, true, platform), "plain encrypted", JSON.stringify([access, platform]));
			}
		}
		// On a Mac only the choice itself closes the plain port: while nothing is chosen, a proxy set up by hand may stand in front of it.
		for (const phone of [false, true]) {
			strictEqual(open(LAN, phone, "darwin"), "- encrypted");
			strictEqual(open(null, phone, "darwin"), "plain encrypted");
			for (const access of [LAN, null]) strictEqual(open(access, phone, "win32"), "- encrypted");
		}
	} },
	{ name: "no phone port is open while the app port is off", run: ({ ports }) => {
		for (const appPort of [0, -1, Number.NaN]) for (const access of [DOMAIN, TAILSCALE, LAN, null, "invalid"] as const) {
			for (const encryptedPhone of [false, true]) for (const platform of ["darwin", "win32"] as const) {
				deepStrictEqual(ports.phonePorts({ appPort, access, encryptedPhone, platform }), { plain: false, encrypted: false });
			}
		}
		deepStrictEqual(ports.phonePorts({ appPort: 1, access: null, encryptedPhone: false, platform: "darwin" }), { plain: true, encrypted: true });
	} },
	{ name: "only home Wi-Fi and an install without a choice enroll on the encrypted port", run: ({ ports }) => {
		deepStrictEqual([LAN, null, DOMAIN, TAILSCALE, "invalid" as const].map((access) => ports.enrollsEncrypted(access)), [true, true, false, false, false]);
	} },
	{ name: "home Wi-Fi counts as chosen only when it was chosen, not while nothing is chosen", run: ({ ports }) => {
		deepStrictEqual([LAN, null, DOMAIN, TAILSCALE, "invalid" as const].map((access) => ports.choseHomeWifi(access)), [true, false, false, false, false]);
	} },
	{ name: "a wanted port that may not open is held closed, an open one stays open, and a look decides for that moment only", run: (m) => {
		const { events, state, owner } = recorder(m, { plain: true, encrypted: true }, () => false);
		owner.sync();
		deepStrictEqual([events, owner.held, owner.problem], [[], ["plain", "encrypted"], null]);
		owner.sync((port) => port === "encrypted");
		deepStrictEqual([events.splice(0), owner.held], [["encrypted open"], ["plain"]]);
		deepStrictEqual([owner.isOpen("plain"), owner.isOpen("encrypted")], [false, true]);
		owner.sync();
		deepStrictEqual([events, owner.held], [[], ["plain"]], "without a look nothing more opens, and nothing closes");
		owner.sync(() => true);
		deepStrictEqual([events.splice(0), owner.held], [["plain open"], []]);
		state.wanted = { plain: false, encrypted: false };
		owner.sync();
		deepStrictEqual([events.splice(0), owner.held], [["plain stop", "encrypted stop"], []], "a port nobody wants is not held");
		state.wanted = { plain: false, encrypted: true };
		owner.sync();
		deepStrictEqual([events, owner.held], [[], ["encrypted"]], "a port that was closed needs a new look");
	} },
	{ name: "the port numbers follow the wanted set", run: ({ ports }) => {
		deepStrictEqual([[false, false], [true, false], [false, true], [true, true]].map(([plain, encrypted]) => ports.portNumbers({ plain: plain!, encrypted: encrypted! }, 8701, 8702)), [[], [8701], [8702], [8701, 8702]]);
	} },
	{ name: "the encrypted address keeps the host and takes the encrypted port", run: ({ ports }) => {
		strictEqual(ports.encryptedUrl("http://192.168.0.5:8701", 8702), "https://192.168.0.5:8702");
		strictEqual(ports.encryptedUrl("http://192.168.0.5:18701", 443), "https://192.168.0.5:443");
		deepStrictEqual([LAN, DOMAIN, TAILSCALE].map((record) => ports.phoneUrl(record, 8702)), ["https://192.168.0.5:8702", DOMAIN.url, TAILSCALE.url]);
	} },
	{ name: "the listeners follow the wanted set while the gateway runs and keep one that stays wanted", run: (m) => {
		const { events, state, owner } = recorder(m, { plain: true, encrypted: false });
		state.answering = { plain: 2, encrypted: 3 };
		owner.sync();
		owner.sync();
		deepStrictEqual(events.splice(0), ["plain open"]);
		strictEqual(owner.pendingRequests, 2);
		state.wanted = { plain: true, encrypted: true };
		owner.sync();
		strictEqual(owner.pendingRequests, 5);
		state.answering = { plain: 0, encrypted: 0 };
		deepStrictEqual(owner.open(), ["http:8701", "https:8702"]);
		owner.publish("chat", "x");
		deepStrictEqual(events.splice(0), ["encrypted open", "plain publish chat x", "encrypted publish chat x"]);
		state.wanted = { plain: false, encrypted: true };
		owner.sync();
		owner.publish("chat", "y");
		deepStrictEqual(events.splice(0), ["plain stop", "encrypted publish chat y"]);
		state.wanted = { plain: true, encrypted: false };
		owner.sync();
		deepStrictEqual(events.splice(0).sort(), ["encrypted stop", "plain open"]);
		owner.stop();
		owner.publish("chat", "z");
		deepStrictEqual(events, ["plain stop"]);
	} },
	{ name: "a port that closes ends its open connections once its answers are out, so no chat stays that would get no event any more; the other port is left alone", run: async (m) => {
		const { events, state, owner, ended } = recorder(m, { plain: true, encrypted: true });
		for (const [closing, other] of [["plain", "encrypted"], ["encrypted", "plain"]] as const) {
			state.wanted = { plain: true, encrypted: true };
			owner.sync();
			events.splice(0);
			state.answering[closing] = 1;
			state.wanted = { ...state.wanted, [closing]: false };
			const cut = ended().then((name) => { events.push(`${name} ended`); });
			owner.sync();
			await Promise.resolve();
			deepStrictEqual(events, [`${closing} stop`], "an answer is still under way");
			state.answering[closing] = 0;
			await cut;
			deepStrictEqual([events, owner.isOpen(closing), owner.isOpen(other)], [[`${closing} stop`, `${closing} ended`], false, true]);
		}
	} },
	{ name: "a port that opens again while the closed one still answers gets a listener of its own, which the late end of the old chats leaves alone", run: async ({ ports }) => {
		const events: string[] = [];
		const answering = [1, 0];
		const cut = Promise.withResolvers<void>();
		let opened = 0;
		let plain = true;
		const owner = new ports.PhoneListeners({
			wanted: () => ({ plain, encrypted: false }),
			openPlain: () => {
				const nth = opened++;
				return {
					publish: () => { events.push(`${nth} publish`); },
					stop: (all) => {
						events.push(`${nth} ${all ? "ended" : "stop"}`);
						if (all) cut.resolve();
					},
					get pendingRequests() { return answering[nth]!; },
					url: new URL("http://192.168.0.5:8701"),
				};
			},
			openEncrypted: () => { throw new Error("not wanted"); },
		});
		owner.sync();
		plain = false;
		owner.sync();
		plain = true;
		owner.sync();
		deepStrictEqual([events.splice(0), opened, owner.isOpen("plain")], [["0 stop"], 2, true]);
		answering[0] = 0;
		await cut.promise;
		owner.publish("chat", "x");
		deepStrictEqual([events, owner.isOpen("plain")], [["0 ended", "1 publish"], true]);
	} },
	{ name: "when the gateway ends, both ports take no new connection at once, each ends its chats after its own answers, and a second end does nothing more", run: async (m) => {
		const { events, state, owner, ended } = recorder(m, { plain: true, encrypted: true });
		owner.sync();
		events.splice(0);
		state.answering = { plain: 1, encrypted: 1 };
		const first = ended();
		owner.stop();
		owner.stop();
		deepStrictEqual([events.splice(0), owner.open()], [["plain stop", "encrypted stop"], []]);
		state.answering.encrypted = 0;
		strictEqual(await first, "encrypted");
		const second = ended();
		state.answering.plain = 0;
		strictEqual(await second, "plain");
		deepStrictEqual(events, []);
	} },
	{ name: "an encrypted port that cannot open is a problem, not a stop, and the next sync tries again", run: (m) => {
		const { events, state, owner } = recorder(m, { plain: true, encrypted: true });
		state.fail = new Error("port in use");
		owner.sync();
		strictEqual(owner.problem, state.fail);
		deepStrictEqual(events.splice(0), ["plain open"]);
		state.fail = null;
		owner.sync();
		strictEqual(owner.problem, null);
		deepStrictEqual(events.splice(0), ["encrypted open"]);
		state.wanted = { plain: true, encrypted: false };
		owner.sync();
		state.fail = new Error("again");
		state.wanted = { plain: true, encrypted: true };
		owner.sync();
		strictEqual(owner.problem, state.fail);
		state.wanted = { plain: true, encrypted: false };
		owner.sync();
		strictEqual(owner.problem, null, "a port nobody wants has no problem");
	} },
	{ name: "the identity is made once and every later start reads the same one", run: ({ tls }) => withSecrets((dir, file) => {
		const first = tls.appIdentity(dir);
		const text = readFileSync(file, "utf8");
		deepStrictEqual(tls.appIdentity(dir), first);
		strictEqual(readFileSync(file, "utf8"), text);
		deepStrictEqual(readdirSync(dir), ["app-tls.json"], "no temporary file stays");
		if (process.platform !== "win32") strictEqual(statSync(file).mode & 0o777, 0o600);
		const saved = JSON.parse(text) as { version: number; key: string; cert: string };
		deepStrictEqual(saved, { version: 1, key: first.key, cert: first.cert });
		const key = createPrivateKey(saved.key);
		deepStrictEqual([key.asymmetricKeyType, key.export({ type: "pkcs8", format: "pem" })], ["ec", saved.key]);
	}) },
	{ name: "the certificate is a self-signed P-256 one named zigmini and the pin is the hash of its key", run: ({ tls }) => withSecrets((dir) => {
		const { cert, pin } = tls.appIdentity(dir);
		const x509 = new X509Certificate(cert);
		deepStrictEqual([x509.subject, x509.issuer], ["CN=zigmini", "CN=zigmini"]);
		strictEqual(x509.verify(x509.publicKey), true);
		strictEqual(x509.publicKey.asymmetricKeyDetails?.namedCurve, "prime256v1");
		deepStrictEqual([new Date(x509.validFrom).toISOString(), new Date(x509.validTo).toISOString()], ["2025-01-01T00:00:00.000Z", "9999-12-31T23:59:59.000Z"]);
		// 16 random bytes, the first one 0x40 to 0x7f: positive, and never shortened by a leading zero. Several, because they are random.
		for (let i = 0; i < 10; i++) withSecrets((other) => {
			const { serialNumber } = new X509Certificate(tls.appIdentity(other).cert);
			ok(/^[4-7][0-9A-F]{31}$/.test(serialNumber), serialNumber);
		});
		ok(/^[A-Za-z0-9_-]{43}$/.test(pin), pin);
		strictEqual(pin, createHash("sha256").update(x509.publicKey.export({ type: "spki", format: "der" })).digest("base64url"));
	}) },
	{ name: "two installs have two identities, also in a secrets folder that is there already", run: ({ tls }) => withSecrets((one) => withSecrets((two) => {
		mkdirSync(two);
		notStrictEqual(tls.appIdentity(one).pin, tls.appIdentity(two).pin);
	})) },
	{ name: "a file that cannot be used is an error that names it and stays as it was", run: ({ tls }) => withSecrets((dir, file) => {
		const good = tls.appIdentity(dir);
		const other = { version: 1, key: "", cert: "" };
		withSecrets((second) => Object.assign(other, { key: tls.appIdentity(second).key }));
		for (const text of ["", "{", "null", "{}", JSON.stringify({ version: 2, key: good.key, cert: good.cert }), JSON.stringify({ version: 1, key: good.key, cert: "x" }),
			JSON.stringify({ version: 1, key: "x", cert: good.cert }), JSON.stringify({ version: 1, key: { key: good.key }, cert: good.cert }), JSON.stringify({ version: 1, key: other.key, cert: good.cert })]) {
			writeFileSync(file, text);
			throws(() => tls.appIdentity(dir), (error: unknown) => error instanceof tls.AppIdentityError && error.file === file, text.slice(0, 40));
			strictEqual(readFileSync(file, "utf8"), text);
		}
		rmSync(file);
		mkdirSync(file);
		throws(() => tls.appIdentity(dir), tls.AppIdentityError, "a file that cannot be read");
	}) },
];

/** A port that is forgotten without being closed. The shared operators leave an assignment alone. */
export const PORT_NOT_CLOSED: MutationOperator = { name: "port-not-closed", pattern: /\bclose\(this\.\w+\)/g, replace: () => "null" };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/phone-ports.ts", anchor: "isOpen(port" },
	{ file: "src/phone-ports.ts", anchor: "export function choseHomeWifi(" },
	{ file: "src/phone-ports.ts", anchor: "export function enrollsEncrypted(" },
	{ file: "src/phone-ports.ts", anchor: "export function phonePorts(" },
	{ file: "src/phone-ports.ts", anchor: "export function encryptedUrl(" },
	{ file: "src/phone-ports.ts", anchor: "export function portNumbers(" },
	{ file: "src/phone-ports.ts", anchor: "function close(" },
	{ file: "src/phone-ports.ts", anchor: "sync(mayOpen" },
	{ file: "src/phone-ports.ts", anchor: "stop(): void {" },
	{ file: "src/app-tls.ts", anchor: "function len(" },
	{ file: "src/app-tls.ts", anchor: "function selfSigned(" },
	{ file: "src/app-tls.ts", anchor: "export function pinOf(" },
	{ file: "src/app-tls.ts", anchor: "export function readAppIdentity(" },
	{ file: "src/app-tls.ts", anchor: "export function appIdentity(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	tls: await import(join(src, "app-tls.ts")),
	ports: await import(join(src, "phone-ports.ts")),
}) as Modules;
