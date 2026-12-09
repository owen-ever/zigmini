# Todo 20 independent verification, attempt 2 (manual QA matrix)

Verifier: omo senpi-task child st_01a22b7a (claude-opus-5-5), 2026-12-01. Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t20 at HEAD
3d7344f8, with attempt 2 and the Tailscale amendment uncommitted. All 26 files in attempt-2/doneclaim.json sourceSha256 match, before and after this run.

**Verdict: needs-fix (confidence 0.85).** V20-2 through V20-7 are fixed at the cause. Each one fails first on the attempt-1 bytes and passes on the final bytes with
the same inputs, including on the real Aside browser. The V20-1 Host guard and the port-scoped loopback rule work as decided. Two blocking gaps remain;
details in verify-attempt-2.json:
- **V2-1:** the names a proxy puts in front of the gateway web port (Tailscale Serve `https://<ts-name>/`, an owner-domain proxy) are not protected for the
  agent's browser, and the Host guard now answers them with the admin page.
- **V2-2:** a `<label>` for a submit button is bound to the form action, not to the button's `formaction`.

## Trees
- `fin`: worktree files incl. tracked .omo; diff -rq identical to the worktree.
- `fing`: git clone --shared at 3d7344f8 plus the 26 files; used for every test that needs .git or tracked .omo.
- `a1`: attempt-1 bytes. 3d7344f8 plus the attempt-1 product diff, taken from this verifier's attempt-1 session log. The executor's frozen copy was
  deleted and no git object holds those bytes. Hashes match attempt 1. The final tree's tests are layered on top.
- `pre-amend`: the final tree with the amendment's recorded replacement pairs reversed.
- `probe`: fin plus the scratch probe tests.
- Engines: own rev-3 (5.1.79-zgw.3, from 47607f41) and rev-7 (5.1.79-zgw.7), built with buildPatched from the read-only shared stock into the own
  ZGW_CONTRACT_ENGINE_CACHE. The shared engine digest is unchanged.
- Every heavy command: df and fseventsd check, clean `env -i`, `bun run heavy test|mutation`, foreground under perl alarm (probes/heavy.sh.txt). Disk stayed at
  56-63 GiB; fseventsd RSS stayed under 13 MB.

## surfaceEvidence
| id | criterion | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | V20-2 a-d, V20-3, V20-1(a) | **real Aside browser**: production AsideAdapter, persistent `aside repl` | `bun probes/real-aside.ts <a1|fin> <out>` (same inputs) | PASS: a1 dispatched or navigated, fin refused before dispatch; navigate closes the tab; dev server opened and read; gateway port refused in 3 spellings, 0 requests | A1, A2, A3 |
| S2 | V20-1(b) Host guard | real isolated gateway (`bun src/main.ts`) from each tree | `VP_TS=<variant> bun test test/contract/v2-host-probe.contract.test.ts` in a1, pre-amend, fin | PASS: a1 serves the admin page to an alias; fin refuses every browser-producible alias form, page and ws; client names 200 | A4 |
| S3 | Tailscale amendment | same gateway, stub CLI | variants stub / none / hang-exec / hang-wrapper / bad-dns | stub 200 (pre-amend 403), none 403, alias 403; startup 3.1 s for hang-exec; **20.5 s for hang-wrapper (V2-4); bad DNSName stops startup (V2-5)** | A4 |
| S4 | executor's own Host contract, fail-first | heavy test | `bun test test/contract/gateway-host.contract.test.ts` on a1, pre-amend, fing | a1 2/2 fail, pre-amend stub fails / none passes, final 2/2 pass (b8) | A5 |
| S5 | V20-1 via a proxy name (QA-T20-A, B03) | real engine + real agent-control (bridge harness, fake CLI) | `bun test test/contract/v2-aside-proxy.contract.test.ts -t V2PROBE` in probe and a1 | **FAIL (V2-1)**: `https://<name>/` opened and read on both trees; only `http://<name>:8700/8701` refused on final | A6 |
| S6 | plan QA | heavy test | `bun test test/unit/agent-tool-aside.test.ts test/contract/agent-tool-aside-hold.contract.test.ts` | PASS: final 67/0 (fresh copy); a1 60/7 | A7 |
| S7 | webfetch still refuses loopback | isProtectedUrl + protectedHost of each tree | `bun probes/webfetch.ts <tree>` | PASS: every loopback and private target refused on final | A8 |
| S8 | equivalent mutant | parseTailscale port 1 vs 2 | `bun probes/equiv.ts fin` | PASS: 132 inputs, 0 differ | A9 |
| S9 | Tailscale discovery under launchd | Bun.which with the launchd PATH | `bun probes/launchd-path.ts fin` | **FAIL (V2-3)**: no CLI found on this Mac (Homebrew install) | A10 |
| S10 | new wiring under mutation | manual mutant M-O (agent-control protects only the web port) | aside, agent-control and gateway-hosts units plus the Aside contract on m-origins | **survives (V2-7)**: 114/0 | A11 |

## adversarialCases
| id | criterion | class | expected | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | V20-1 | alias Host: upper case, trailing dot, other port, no port, IDN, nip.io-style | 403, no page, no ws | PASS | A4 |
| X2 | V20-1 | IPv6 bracket forms | [::1] allowed; [::ffff:7f00:1] fail-closed 403 | PASS | A4 |
| X3 | V20-1 | absolute-form target, duplicate Host, HTTP/1.0 without Host, userinfo or path in Host | Host decides; duplicates refused | PASS (browsers never send these; local Host with an alias target 200 is by design) | A4 |
| X4 | V20-1 | websocket upgrade with alias Host (web and app port) | 403 | PASS | A4 |
| X5 | V20-1(a) | gateway port via localhost or LAN address | refused, 0 requests | PASS | A1 |
| X6 | V20-1(a) | dev page linking to the gateway port, `<base href>`, localhost spelling | refused before dispatch | PASS | A1 |
| X7 | V20-1(a) | dev page redirecting to the gateway port on open | tab closed, refused, no read | PASS (the redirect itself reached the port; page-initiated) | A1 |
| X8 | B03 | iframe of the gateway on an allowed page | frame excluded from read | PASS | A1 |
| X9 | V20-2 class | `<label role=button for=submit>` with formaction to /login or the gateway | refused before dispatch | **FAIL (V2-2)**, pre-existing | A1, A2 |
| X10 | V20-2 class | `<a ping>` to the gateway | page-initiated, as page JS | info (V2-8) | A1 |
| X11 | V20-1 | Tailscale Serve / owner proxy name on 443 or another port | protected | **FAIL (V2-1)** | A6, A4 |
| X12 | amendment | hanging CLI (exec form / wrapper form) and malformed output | startup at most 3 s; no crash | exec PASS, **wrapper FAIL (V2-4), malformed FAIL (V2-5)** | A4 |
| X13 | amendment | request path while the CLI hangs | untouched | PASS (health answers immediately; allows() never runs the CLI) | A4 |
| X14 | DNS name resolving to loopback in a real browser | needs public DNS | n/a: covered by the Host guard with a raw Host (X1); not run, because running it means relying on public DNS | not_applicable | - |

## Fixture fidelity
The executor's simulator now models XHTML, SVG, xlink, prefix, `<base target>` and link nesting. The real-browser runs above agree with it for every V20-2
pattern. The simulator does not model `<label for>` activation; that gap is V2-2. The real-browser `xlink:href`-only SVG link gets no ref at all, so it can't
be clicked either.

## Gates on the final bytes
| gate | result |
| --- | --- |
| tsc | exit 0 |
| plan QA, fresh copy | 67/0 (a1 60/7) |
| units (git-backed, 372 non-timing) | 6124/3. The 3 are android-release-signing, which passes alone 14/0 on both final and a1 (load). The 8 timing-list files pass alone. |
| contracts b1-b8 | 12/0, 18/0, 32/0, 56/0, 18/0, 72/2 (diagrams pinned engine, environment, same as attempt 1), 61/0, 12/1 (provider-process: load, 1/0 alone on final and on 3d7344f8) |
| code tools / research+control-native | 4/0 / 46/0 |
| rev-7 policy-gate + registry | 2/0 |
| ownership x3 | 48/0 |
| task-16 probes | 16/0 |
| known failures | 11/19, same 19 names |
| mutation (fresh seeds) | aside 288/288, held 56/56, gateway-hosts 41/41 (1 equivalent, accepted), t08 10/10 + 10/10 |
| manifest re-derive | 16 patches, 83/83, sha256 06dbcc48...0880; engine untouched |
| scan | see verify-attempt-2.json `scan` |

## artifactRefs
| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | json | real Aside run, final bytes | real-aside/real-aside-final.json |
| A2 | json | real Aside run, attempt-1 bytes (same inputs) | real-aside/real-aside-attempt1-bytes.json |
| A3 | text | port-filtered leftover-tab count after both runs | real-aside/leftover-after-runs.txt |
| A4 | json | Host probes per tree and Tailscale variant | contract-evidence/hp-a1, hp-pre, hp-fin |
| A5 | json/log | executor Host contract on a1 and pre-amend | contract-evidence/hc-a1, hc-pre; logs/hostcontract-*.filtered.txt |
| A6 | json | proxy-name probe through the real agent-control | contract-evidence/proxy-final, proxy-attempt1-bytes; probes/v2-aside-proxy-appended-cases.ts.txt |
| A7 | log/json | plan QA final and a1 | logs/planqa-*.filtered.txt; contract-evidence/planqa-* |
| A8 | text | webfetch vs Aside rule | out/webfetch-vs-aside-rule.txt |
| A9 | text | equivalent-mutant fuzz | out/equivalent-mutant-fuzz.txt |
| A10 | text | tailscale under launchd PATH | out/tailscale-under-launchd-path.txt |
| A11 | log | manual mutant M-O | logs/manual-m-origins.filtered.txt |
| A12 | log | all gate runs | logs/*.filtered.txt, logs/chain*-summary.txt, logs/probes-summary.txt, logs/known-names.txt |
| A13 | json | mutation records | mutation-runs/ |
| A14 | text | probe and runner sources, attempt-1 product diff | probes/ |
