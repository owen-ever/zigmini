# Todo 1 runs: baseline, fail-before, after (filtered output; full logs stay outside the repository)

Command for every run: `bun run heavy test --clean-env -- <script> <lane worktree>`; scripts run3.sh and run4.sh (stage folders
under /tmp, removed at the end of each script, shown as <stage>).

## Run 3 (baseline before/after the harness change; fail-before A; after; tsc)

Fail-before A = HEAD tree plus the new tests and fixture only (no harness option, no src/accounts/engine-methods.ts).
TSC_RC=1 here was two type errors in the new contract test (`expect(unknown).toEqual`), fixed by typing the
`verify_api_key` result; run 4 repeats tsc and the changed file.

```
STAGE_DIR_CREATED=<stage>
== baseline-before (HEAD tree, unchanged harness)
(pass) an enforcing engine authenticates the bridge and preserves first and next turns [7287.71ms]
(pass) an enforcing engine rejects a raw requester while the authenticated bridge stays usable [3807.70ms]
(pass) native RPC and slash listing see shared accounts on a cache hit [5274.76ms]
(pass) slash pin updates shared selection without changing credentials or session configuration [4593.28ms]
(pass) nonexistent account rejection preserves the shared credential file [5836.33ms]
(pass) account commands refresh external shared-auth changes in retained sessions [4728.99ms]
(pass) gateway Hub dispatches account switching to native without invoking the model [5790.71ms]
 7 pass
 0 fail
Ran 7 tests across 2 files. [37.36s]
BASELINE_BEFORE_RC=0
== fail-before (HEAD tree + new tests and fixture, no harness option, no src/accounts/engine-methods.ts)
error: Cannot find module '<stage>/failbefore/src/accounts/engine-methods.ts' from '<stage>/failbefore/test/unit/engine-auth-methods.guards.ts'
(fail) engine auth methods guard: methods: Claude login methods and account name prompt equal the engine's [0.23ms]
error: Cannot find module '<stage>/failbefore/src/accounts/engine-methods.ts' from '<stage>/failbefore/test/unit/engine-auth-methods.guards.ts'
(fail) engine auth methods guard: methods: ChatGPT routes and legacy login methods equal the engine's [0.02ms]
error: Cannot find module '<stage>/failbefore/src/accounts/engine-methods.ts' from '<stage>/failbefore/test/unit/engine-auth-methods.guards.ts'
(fail) engine auth methods guard: methods: device-code-only providers equal the engine's flows [0.02ms]
error: Cannot find module '<stage>/failbefore/src/accounts/engine-methods.ts' from '<stage>/failbefore/test/unit/engine-auth-methods.guards.ts'
(fail) engine auth methods guard: methods: terminalOnly marks device-code logins and nothing else [0.01ms]
error: Cannot find module '<stage>/failbefore/src/accounts/engine-methods.ts' from '<stage>/failbefore/test/unit/engine-auth-methods.guards.ts'
(fail) engine auth methods guard: gate: the fake model gate accepts only the fake key and issued tokens
error: Cannot find module '<stage>/failbefore/src/accounts/engine-methods.ts' from '<stage>/failbefore/test/unit/engine-auth-methods.guards.ts'
(fail) engine auth methods guard: paste: a pasted code or redirect URL yields the code only for the login's state
error: Cannot find module '<stage>/failbefore/src/accounts/engine-methods.ts' from '<stage>/failbefore/test/unit/engine-auth-methods.guards.ts'
(fail) engine auth methods guard: env: fakeAuth drops every engine credential variable and its numbered slots, nothing else
 0 pass
 7 fail
Ran 7 tests across 1 file. [61.00ms]
FAIL_BEFORE_GUARDS_RC=1
error: Cannot find module '../../src/accounts/engine-methods.ts' from '<stage>/failbefore/test/contract/accounts-rpc.contract.test.ts'
 0 pass
 1 fail
Ran 1 test across 1 file. [22.00ms]
FAIL_BEFORE_CONTRACT_RC=1
== after (lane worktree)
(pass) an enforcing engine authenticates the bridge and preserves first and next turns [8515.03ms]
(pass) an enforcing engine rejects a raw requester while the authenticated bridge stays usable [3577.01ms]
(pass) native RPC and slash listing see shared accounts on a cache hit [5138.90ms]
(pass) slash pin updates shared selection without changing credentials or session configuration [5109.59ms]
(pass) nonexistent account rejection preserves the shared credential file [5478.55ms]
(pass) account commands refresh external shared-auth changes in retained sessions [4934.07ms]
(pass) gateway Hub dispatches account switching to native without invoking the model [5050.41ms]
 7 pass
 0 fail
Ran 7 tests across 2 files. [37.84s]
BASELINE_AFTER_RC=0
(pass) fact 1: an accounts session opened without zgw_conv is not main, the hub drops its frames, native maintenance refuses it while open [40.74ms]
(pass) fact 2: get_auth_providers lists Claude, ChatGPT, the fake providers and the device-code providers, none configured from the environment [2.26ms]
(pass) fact 2: a fake key is verified, stored and shown only by its last four characters [16.51ms]
(pass) fact 3: a fake OAuth login sends url, progress and two dialogs on the accounts session and ends with success [11.45ms]
(pass) fact 3: a later login asks the Claude-shaped name prompt and slotId signs the same account in again [18.63ms]
(pass) QA failure: a wrong pasted code ends with success false and stores no credential [4.59ms]
(pass) QA cancel: login_cancel mid-dialog ends the login and leaves no dialog in the engine or the bridge [8.19ms]
(pass) fact 3: a login of another provider does not abort the running one; ChatGPT asks its route first [8.78ms]
(pass) fact 5: the browser method takes the pasted redirect URL of its own login and refuses another login's [20.79ms]
(pass) no key, code or token leaves the engine; the accounts session closes and native maintenance passes again [25.41ms]
(pass) engine auth methods guard: methods: Claude login methods and account name prompt equal the engine's [0.41ms]
(pass) engine auth methods guard: methods: ChatGPT routes and legacy login methods equal the engine's [0.51ms]
(pass) engine auth methods guard: methods: device-code-only providers equal the engine's flows [5.53ms]
(pass) engine auth methods guard: methods: terminalOnly marks device-code logins and nothing else [0.13ms]
(pass) engine auth methods guard: gate: the fake model gate accepts only the fake key and issued tokens [0.08ms]
(pass) engine auth methods guard: paste: a pasted code or redirect URL yields the code only for the login's state [0.09ms]
(pass) engine auth methods guard: env: fakeAuth drops every engine credential variable and its numbered slots, nothing else [3.38ms]
 17 pass
 0 fail
Ran 17 tests across 2 files. [8.48s]
NEW_TESTS_RC=0
test/contract/accounts-rpc.contract.test.ts(122,12): error TS2769: No overload matches this call.
test/contract/accounts-rpc.contract.test.ts(123,122): error TS2769: No overload matches this call.
TSC_RC=1
STAGE_DIR_REMOVED=<stage>
RUN3_RC=1
error: script "heavy" exited with code 1
```

## Run 4 (fail-before B; after; tsc)

Fail-before B = HEAD tree plus every new file except the harness change: the guards that need only the new module pass, the env guard
fails (no `withoutProviderCredentials`), and every contract case fails (no `fakeAuth`: the harness starts with the `fake` provider
configured, no fake sign-in providers, no auth gate).

```
STAGE_DIR_CREATED=<stage>
== fail-before B (HEAD tree + all new files except the harness change)
(pass) engine auth methods guard: methods: Claude login methods and account name prompt equal the engine's [2.21ms]
(pass) engine auth methods guard: methods: ChatGPT routes and legacy login methods equal the engine's [0.39ms]
(pass) engine auth methods guard: methods: device-code-only providers equal the engine's flows [4.74ms]
(pass) engine auth methods guard: methods: terminalOnly marks device-code logins and nothing else [0.12ms]
(pass) engine auth methods guard: gate: the fake model gate accepts only the fake key and issued tokens [0.08ms]
(pass) engine auth methods guard: paste: a pasted code or redirect URL yields the code only for the login's state [0.08ms]
(pass) engine auth methods guard: login: the fake login asks url, progress, method and code, stores only the accepted code, then asks the Claude-shaped name [0.96ms]
(fail) engine auth methods guard: env: fakeAuth drops every engine credential variable and its numbered slots, nothing else [5.62ms]
 7 pass
 1 fail
Ran 8 tests across 1 file. [47.00ms]
FAIL_BEFORE_B_GUARDS_RC=1
error: fact 1 select did not complete within 20000ms
(fail) fact 1: an accounts session opened without zgw_conv is not main, the hub drops its frames, native maintenance refuses it while open [20009.32ms]
error: expect(received).toEqual(expected)
(fail) fact 2: get_auth_providers lists Claude, ChatGPT, the fake providers and the device-code providers, none configured from the environment [3.81ms]
error: expect(received).toEqual(expected)
(fail) fact 2: a fake key is verified, stored and shown only by its last four characters [1.62ms]
(fail) fact 3: a fake OAuth login sends url, progress and two dialogs on the accounts session and ends with success [5001.47ms]
error: omo_disconnected
(fail) fact 3: a later login asks the Claude-shaped name prompt and slotId signs the same account in again [1.64ms]
error: omo_not_connected
(fail) QA failure: a wrong pasted code ends with success false and stores no credential [0.49ms]
error: omo_not_connected
(fail) QA cancel: login_cancel mid-dialog ends the login and leaves no dialog in the engine or the bridge [0.85ms]
error: omo_not_connected
(fail) fact 3: a login of another provider does not abort the running one; ChatGPT asks its route first [0.31ms]
error: omo_not_connected
(fail) fact 5: the browser method takes the pasted redirect URL of its own login and refuses another login's [1.13ms]
(fail) no key, code or token leaves the engine; the accounts session closes and native maintenance passes again [3.47ms]
error: omo_disconnected
(fail) (unnamed) [1926.65ms]
 0 pass
 11 fail
Ran 11 tests across 1 file. [32.65s]
FAIL_BEFORE_B_CONTRACT_RC=1
== after (lane worktree)
(pass) fact 1: an accounts session opened without zgw_conv is not main, the hub drops its frames, native maintenance refuses it while open [49.59ms]
(pass) fact 2: get_auth_providers lists Claude, ChatGPT, the fake providers and the device-code providers, none configured from the environment [2.73ms]
(pass) fact 2: a fake key is verified, stored and shown only by its last four characters [17.55ms]
(pass) fact 3: a fake OAuth login sends url, progress and two dialogs on the accounts session and ends with success [12.16ms]
(pass) fact 3: a later login asks the Claude-shaped name prompt and slotId signs the same account in again [20.76ms]
(pass) QA failure: a wrong pasted code ends with success false and stores no credential [5.50ms]
(pass) QA cancel: login_cancel mid-dialog ends the login and leaves no dialog in the engine or the bridge [14.34ms]
(pass) fact 3: a login of another provider does not abort the running one; ChatGPT asks its route first [7.41ms]
(pass) fact 5: the browser method takes the pasted redirect URL of its own login and refuses another login's [21.66ms]
(pass) no key, code or token leaves the engine; the accounts session closes and native maintenance passes again [25.49ms]
(pass) engine auth methods guard: methods: Claude login methods and account name prompt equal the engine's [0.64ms]
(pass) engine auth methods guard: methods: ChatGPT routes and legacy login methods equal the engine's [0.51ms]
(pass) engine auth methods guard: methods: device-code-only providers equal the engine's flows [5.21ms]
(pass) engine auth methods guard: methods: terminalOnly marks device-code logins and nothing else [0.12ms]
(pass) engine auth methods guard: gate: the fake model gate accepts only the fake key and issued tokens [0.12ms]
(pass) engine auth methods guard: paste: a pasted code or redirect URL yields the code only for the login's state [0.12ms]
(pass) engine auth methods guard: login: the fake login asks url, progress, method and code, stores only the accepted code, then asks the Claude-shaped name [1.17ms]
(pass) engine auth methods guard: env: fakeAuth drops every engine credential variable and its numbered slots, nothing else [3.42ms]
 18 pass
 0 fail
Ran 18 tests across 2 files. [7.97s]
NEW_TESTS_RC=0
TSC_RC=0
STAGE_DIR_REMOVED=<stage>
RUN4_RC=0
```
