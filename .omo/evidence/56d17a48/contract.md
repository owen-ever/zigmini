# Phone connection over home Wi-Fi: contract (work 56d17a48)

The gateway, the web page, the terminal command and the Android app follow this text. Two parts, in separate commits:
**part 1 encryption** and **part 2 approval on the computer**. Part 1 works without part 2. The app handles both answers of the
exchange (200 and 202), so part 2 can be taken out of the gateway without changing the app.

## 1. Ports by access method

"Plain port" is `ZGW_LAN_PORT` (8701). "Encrypted port" is `ZGW_LAN_TLS_PORT`, by default the plain port + 1 (8702). Nobody has to set it.
Both listen on `ZGW_LAN_HOST` (0.0.0.0). While the app port is off (`ZGW_LAN_PORT` unset or 0) both stay closed, whatever `access.json` says and also when
`ZGW_LAN_TLS_PORT` is set: no phone can connect, and neither 8702 nor port 1 (0 + 1) may open. A test guards this.

| Access method | Plain port (http) | Encrypted port (https, own certificate) | Enrollment QR |
|---|---|---|---|
| Own domain | open on every address, as before. The reverse proxy may run on another device and connects with http | closed (*) | version 1, `https://<domain>` |
| Tailscale | open on every address, as before | closed (*) | version 1, `http://<tailscale name>:<plain port>` |
| Home Wi-Fi only, or nothing chosen, on a Mac | open for one more version, only for phones enrolled before. No new enrollment | open | version 2, `https://<Wi-Fi address>:<encrypted port>` + fingerprint |
| Home Wi-Fi only, on Windows | closed: there is no older Windows app to serve | open | version 2 |

(*) It stays open while a phone enrolled through it is still registered. Choosing another method never cut a connected phone before,
and does not now.

- `access.json` keeps its format and its `http://<address>:<plain port>` url for `lan`, so a rollback to an older version still works. The
  encrypted address is derived from it.
- An `access.json` with a url but without a valid choice (written by hand) keeps working as before: plain port, version 1.
- The gateway opens and closes the listeners when the method changes; no restart.
- When the encrypted port cannot be opened (another program has it, or the identity file is damaged), the gateway keeps running. `GET
  /api/access` and the token request say why. It never falls back to an unencrypted QR.

## 2. Identity of the computer

- File `<home>/secrets/app-tls.json`: `{ "version": 1, "key": <PKCS #8 PEM>, "cert": <PEM> }`, mode 600, written to a temporary file in the
  same folder and renamed. Made once, on the first need. Restarts and updates keep it.
- P-256 key, self-signed X.509 v3 certificate, `CN=zigmini`, valid until 9999-12-31, made with `node:crypto` only. No external program, so
  Windows works the same way.
- A missing file makes a new identity. A file that is there but cannot be read or parsed is an error that names the file; it is never
  replaced silently, because every phone would have to enroll again.
- **Fingerprint (`pin`)** = base64url without padding of SHA-256 over the DER SubjectPublicKeyInfo of the certificate: 43 characters.

## 3. Enrollment text (QR and "Copy the enrollment text")

- Version 1, unchanged: `zigmini://enroll?v=1&u=<address>&t=<token>&g=<gateway id>&n=<agent name>`
- Version 2: `zigmini://enroll?v=2&u=<https address>&f=<pin>&t=<token>&g=<gateway id>&n=<agent name>`
- The app takes version 2 only with an `https` address and a 43 character pin. A version 1 text with `f`, or a version 2 text without it, is refused.
- An app from before this change answers a version 2 QR with its fixed text "This is not a Zigmini device enrollment QR code." That
  text cannot be changed any more, so the web page and `zigmini pair` say next to a version 2 QR: if the app says so, update the app first.
- The new app answers any higher version with "This QR code needs a newer app. Update the app."

A token is bound to the port kind it was made for (`enroll_tokens.encrypted`). A version 2 token is unknown on the plain port (401
`invalid_token`) and stays unused there; a version 1 token is unknown on the encrypted port.

## 4. The app checks the computer

- `GatewayEntry.pin` is saved with the gateway. `GatewayApi` takes the pin and builds its own client from it, so no caller can forget it: REST,
  the chat socket, the background notification socket, images, icons, documents, accounts, language and security settings all use `GatewayApi.http`.
- The pinned client compares the fingerprint of the certificate inside the TLS handshake, before any HTTP byte. No match: the connection ends
  and neither the token nor the credential is sent. The host name check compares the same pin again; nothing answers a plain `true`.
- Without a pin the normal certificate check of the phone applies, unchanged. Image URLs that are not on the gateway use the normal client.
- A pin with an address that is not `https` is a programming error and throws.
- A mismatch shows its own text: this is not the computer the phone was enrolled with; if zigmini was installed anew there, enroll again.

## 5. Exchange, encrypted port

`POST /api/enroll/exchange` `{ token, deviceName, model, replaces? }`. `replaces` is the credential this phone already has for the same gateway
id; it proves the old registration, which is removed (and its sockets closed) when the new one is complete.

- Part 1: `200 { deviceId, credential, gatewayId }`
- Part 2: `202 { state: "pending", claim, code, msLeft, gatewayId }`. `claim` is 43 base64url characters. No device exists yet and no credential was made.
- Errors as before: 400 `invalid_body`, 401 `invalid_token`, 403 `app_only`, 410 `token_used` / `token_expired`, 429 `rate_limited`.

`devices.encrypted` is 1 for a phone enrolled here. Each port takes only the credentials it gave out: one from the encrypted port gets 401 on the plain
port, and the other way round.

## 6. Approval on the computer (part 2, encrypted port only)

`GET /api/enroll/request`, `Authorization: Bearer <claim>`, app only:

| Answer | Meaning | The app |
|---|---|---|
| 200 `{ state: "pending", code, msLeft }` | nobody answered yet | shows the number, asks again every 2 s |
| 200 `{ state: "approved", deviceId, credential, gatewayId }` | allowed | saves the credential and opens the chat |
| 200 `{ state: "denied" }` | denied on the computer | says so |
| 410 `{ error: "request_ended" }` | 10 minutes passed, or the gateway restarted | says so: make a new QR code and scan it |

**Cancel on the phone** (main, 2026-12-26): `DELETE /api/enroll/request` with the claim, app only. 200 `{ ok: true }`; 410 `request_ended` when there is nothing to
cancel, which the app ignores. The request leaves the lists of the computer at once. A cancel that comes after the computer allowed the phone also takes back
what was collected: the new device row goes. When the cancel does not reach the computer, the request ends after its 10 minutes.

The earlier registration (`replaces`) is therefore removed when the new credential is used for the first time, not when it is handed out: after a cancel or a
lost answer the phone still has a working connection.

While the phone waits, its screen shows only the instruction, the number, the time left and Cancel. Cancel and the Back button end the waiting and lead to the
screen from before the scan. A phone that is connected to a gateway stays connected to it.

- Requests live in memory. The credential and the device row are made when the phone collects the approval, so a phone that never comes
  back leaves no registration. A repeated question after a lost answer gets the same credential until the request ends.
- **Time limit: 10 minutes from the scan**, the same as the QR code. Why a limit: a forgotten request must not wait for an accidental click hours
  later. Why not the old 30 seconds: the user has to walk to the computer. No lockout: a request needs an unused token from the computer.
- Closing the web page or the settings changes nothing; the request shows again when the page opens. A gateway restart ends open requests.
- `device.list` (socket) and `GET /api/devices` carry open requests next to the registered devices: `{ id, name, model, code, status: "pending" |
  "accepted", createdAt, expiresAt, enrollmentId, encrypted: true }`. `accepted`: allowed, the phone has not collected it yet. `enrollmentId` is also in the
  answer of `POST /api/enroll/tokens`. The gateway publishes the list again when a request ends.
- `POST /api/devices/<id>/approve` and `/deny`: 200 `{ ok: true }`, 409 `request_ended`, 403 `mac_only`. Only the computer itself may answer
  (`macOnly`, as for the access method).
- `zigmini pair` with a version 2 QR waits for the request of its own token, shows name, model and number, and asks y/N. Without a terminal to ask
  in, it points at the web page.
- The old 4-digit feature is reused (request row, approve and deny routes, `PairingStatus`, the number on the app's screen). Its lockout, the
  unlock button, `POST /api/device/request` and the browser cookie pairing go away.

## 7. Phones enrolled before, on a Mac with "Home Wi-Fi only"

Only when the saved choice is `lan`. While nothing is chosen, a proxy set up by hand may stand in front of the plain port: new QR codes are version 2 there
too (they always carried the Wi-Fi address), but no phone is told to enroll again, and the next version does not close the plain port.

- They keep working on the plain port for one version. Next version: with this method the plain port stays closed (follow-up in the notes).
- `GET /api/device/status` answers `{ state: "approved", reenroll: true }` to them; the new app shows a notice to enroll again. An older app ignores the key.
- In `device.list` such a device has `reenroll: true`; the web list says "Enroll again" on its row.

- API keys: no change (main, 2026-12-26). With "Home Wi-Fi only" the gateway takes no API key from any phone, also not from one on the encrypted port. Only the
  text changes where it gives a reason that is no longer true (it says a key needs "an https address", and the new address is https): "API keys are accepted
  from a phone over Tailscale or your own domain. With Home Wi-Fi only, enter the key on the Mac." / "API 키는 폰이 Tailscale이나 자기 도메인으로 연결했을 때만
  받습니다. 집 Wi-Fi만을 쓰면 맥에서 입력하세요."

## 8. App download

- Own domain and Tailscale: unchanged, `/app/zigmini.apk?t=...` on the gateway.
- Home Wi-Fi only: the QR code and the app's own update button use `https://github.com/<repository of package.json>/releases/download/v<versionName>/zigmini.apk`.
  Before the gateway gives that address it asks the public GitHub API for that release and compares the asset's `digest` with the sha256 of the APK in its
  own package. Only the same file is offered; a match is remembered.
- No such release, another file, or no internet: 503 `apk_release_missing` / `apk_release_differs` / `apk_release_unreachable` with a text for each. No fallback to http.
- `POST /api/app/download-link` keeps `path` for phones on the plain port (an older app updates itself this way for one more version; Android
  refuses an update signed with another key).
- The release order changes: the GitHub release with the APK comes before `npm publish`, so an updated gateway always finds its app.
