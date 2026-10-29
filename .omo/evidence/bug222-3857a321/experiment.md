# Bug 222: npm publish metadata experiment (work 3857a321, 2026-10-29)

Tools: npm 11.19.1, node v26.9.0, bun 1.4.2 on the release Mac. Nothing was sent to registry.npmjs.org.
The registry was a local capture server (`Bun.serve` on 127.0.0.1, random port) that stored each publish PUT body.
Temporary files were in an owned temp folder under `$TMPDIR` (`zgw-bug222-exp-*`), removed at the end.

## 1. Tarball publish vs folder publish (test package `zgw-exp-pkg@1.0.0`)

| Publish form | Fields starting with `_` in `versions[1.0.0]` | Upload sha256 (first 12) |
| --- | --- | --- |
| `npm publish <tmp>/zgw-exp-pkg-1.0.0.tgz` | `_id`, `_integrity`, `_resolved`, `_from`, `_nodeVersion`, `_npmVersion` | 13dba6a404e8 |
| `npm publish` in the extracted `package/` folder | `_id`, `_nodeVersion`, `_npmVersion` | 13dba6a404e8 |
| `npm publish` in the source folder | `_id`, `_nodeVersion`, `_npmVersion` | 13dba6a404e8 |

The tarball itself had sha256 13dba6a404e8..., so all three uploads carry the same bytes.

## 2. The release form: relative tarball path under the home folder

`npm publish dist/bug222-exp/zgw-exp-pkg-1.0.0.tgz` run in a checkout under the home folder gave:

- `_from`: `file:dist/bug222-exp/zgw-exp-pkg-1.0.0.tgz`
- `_resolved`: `~/Developer/zigmini-gateway-wt/bug222-3857a321/dist/bug222-exp/zgw-exp-pkg-1.0.0.tgz` (written here with `~`; the PUT body held the full home path and the Mac user name)

This is the form of the old step `npm publish dist/release/zigmini-<version>.tgz`. Cause of bug 222: confirmed.

## 3. Repacking the real package

`npm pack --ignore-scripts` of this checkout (227 files, 6568038 bytes), extracted, then `npm pack` again in the extracted
`package/` folder: identical sha256. A folder publish of the extracted release tarball uploads the checked bytes.

## 4. Auth for the capture registry

`npm_config_//127.0.0.1:<port>/:_authToken=capture-only` in the environment is accepted by npm 11.19.1 (publish exit 0).
The real npm token in `~/.npmrc` is keyed to registry.npmjs.org and is not sent to the capture registry.

## 5. Defect found in the parked work-in-progress script (work 54120b15)

The first end-to-end run of `releasePublish(defaultDeps(<temp root>), { publish: false })` hung and was killed at 120 s
(exit 137): `defaultExec` used `Bun.spawnSync`, which blocks the event loop of the process that also serves the capture
registry, so npm's PUT was never answered. The unit tests used a fake exec and did not see it. Fix: `defaultExec` uses
`Bun.spawn` and is awaited (10-minute kill limit per command); guard
`a-child-process-gets-its-put-answered-by-the-in-process-capture-registry` runs a real child process against the capture.

After the fix the same run with the real zigmini 0.9.0-beta.2 tarball passed in 0.8 s:
`release-publish: 발행 메타데이터 검사 통과(로컬 캡처, 위치 필드·개인 문자열 0건, 업로드 바이트 = 검사한 tarball)`,
`publish.json` capture problems `[]`. No real publish was made.
