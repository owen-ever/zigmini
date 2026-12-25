import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, randomBytes, sign, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The identity this computer shows to phones on the home Wi-Fi (work 56d17a48): a key and a self-signed certificate, made once and kept
 * across restarts and updates. The enrollment QR code carries `pin`, so a phone knows the computer by its key and not by a name or an
 * address, which change at home.
 */
export const APP_IDENTITY_FILE = "app-tls.json";

export interface AppIdentity {
	/** PKCS #8 PEM. */
	readonly key: string;
	/** X.509 PEM. */
	readonly cert: string;
	/** SHA-256 of the certificate's SubjectPublicKeyInfo, base64url: 43 characters. */
	readonly pin: string;
}

/** The identity file is there but cannot be used. It is never replaced silently: every phone would have to enroll again. */
export class AppIdentityError extends Error {
	constructor(readonly file: string, cause: unknown) {
		super(`${file}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
	}
}

function len(n: number): Buffer {
	if (n < 128) return Buffer.from([n]);
	return n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]);
}

function der(tag: number, ...parts: Uint8Array[]): Buffer {
	const body = Buffer.concat(parts);
	return Buffer.concat([Buffer.from([tag]), len(body.length), body]);
}

const hex = (text: string) => Buffer.from(text, "hex");
const ECDSA_WITH_SHA256 = der(0x30, hex("06082a8648ce3d040302"));
/** CN=zigmini (RFC 5280, "Issuer"). */
const NAME = der(0x30, der(0x31, der(0x30, hex("0603550403"), der(0x0c, Buffer.from("zigmini")))));
/** Until 9999-12-31: "no expiry" of RFC 5280, "Validity". A date before 2050 is a UTCTime, a later one a GeneralizedTime. */
const VALIDITY = der(0x30, der(0x17, Buffer.from("250101000000Z")), der(0x18, Buffer.from("99991231235959Z")));

/** An X.509 v3 certificate in DER (RFC 5280, 4.1), written by hand because node:crypto cannot make one and Windows has no openssl. */
function selfSigned(privateKey: KeyObject): X509Certificate {
	const serial = randomBytes(16);
	// Positive and without a leading zero byte, as DER wants an integer.
	serial[0] = (serial[0]! & 0x7f) | 0x40;
	const spki = createPublicKey(privateKey).export({ type: "spki", format: "der" });
	const tbs = der(0x30, der(0xa0, hex("020102")), der(0x02, serial), ECDSA_WITH_SHA256, NAME, VALIDITY, NAME, spki);
	return new X509Certificate(der(0x30, tbs, ECDSA_WITH_SHA256, der(0x03, hex("00"), sign("sha256", tbs, privateKey))));
}

/** The fingerprint of a certificate (PEM or DER) as the QR code carries it. */
export function pinOf(cert: string | Uint8Array): string {
	return createHash("sha256").update(new X509Certificate(cert).publicKey.export({ type: "spki", format: "der" })).digest("base64url");
}

/** The saved identity, or null when none was made yet. Throws AppIdentityError for a file that cannot be used. */
export function readAppIdentity(secrets: string): AppIdentity | null {
	const file = join(secrets, APP_IDENTITY_FILE);
	if (!existsSync(file)) return null;
	try {
		const { version, key, cert } = JSON.parse(readFileSync(file, "utf8")) as { version?: unknown; key?: unknown; cert?: unknown };
		if (version !== 1 || typeof key !== "string" || typeof cert !== "string") throw new Error("not an identity this version can read");
		if (!new X509Certificate(cert).checkPrivateKey(createPrivateKey(key))) throw new Error("the key does not belong to the certificate");
		return { key, cert, pin: pinOf(cert) };
	} catch (error) {
		throw new AppIdentityError(file, error);
	}
}

/** The identity of this computer, made on the first call. */
export function appIdentity(secrets: string): AppIdentity {
	const saved = readAppIdentity(secrets);
	if (saved !== null) return saved;
	const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
	const key = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
	const cert = selfSigned(privateKey).toString();
	mkdirSync(secrets, { recursive: true, mode: 0o700 });
	const file = join(secrets, APP_IDENTITY_FILE);
	const temporary = `${file}.${process.pid}`;
	writeFileSync(temporary, `${JSON.stringify({ version: 1, key, cert })}\n`, { mode: 0o600 });
	renameSync(temporary, file);
	return { key, cert, pin: pinOf(cert) };
}

/** The TLS options of a client on this computer that accepts this identity alone; the certificate names no host, so the pin is compared. */
export function trustOnly(identity: AppIdentity) {
	return {
		ca: identity.cert,
		checkServerIdentity: (_host: string, shown: { raw: Buffer }) => pinOf(shown.raw) === identity.pin ? undefined : new Error("another computer answered"),
	};
}
