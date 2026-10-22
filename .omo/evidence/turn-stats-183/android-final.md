# Final combined-tree Android check

Command 13 final combined TPS/compaction tree; public versions unchanged.
Monitor `mon_TDGRMJ8CEEMKFJXT` ran through the shared Android heavy slot:

```sh
./android/build.sh test
```

Result: `BUILD SUCCESSFUL in 2m 33s`, exit 0.
The 76 generated XML suite headers contain 523 cases, zero failures, zero
errors and one skipped case. Thus 522 cases passed. The skipped case is the
existing explicitly live-only `GatewayLiveTest`; it is not represented as a pass
or a new real-device test.

The rebuilt debug APK SHA-256 is unchanged:

`f9113fdc38f762419551ee00ee3d0cd5a834bf3052c69b4dcb534ab33eccefd3`

It equals the retained frozen APK. The integrated DEX scanner, policy inputs
and these APK bytes already passed the fixed security gate with zero findings;
`security-integration.md` is reused rather than rerunning an identical APK
check. The original failing old-scanner comparison remains preserved.

The previous actual owned-emulator captures and TPS-specific Android source
mutation proof remain scoped to the unchanged renderer and class bytes. This
build adds no emulator capture, phone installation or provider call. Existing
large-font header bug184 remains recorded, not fixed here.
