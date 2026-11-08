#!/usr/bin/env bash
# Consumer-only targeted checks using the already installed Android toolchain.
# Run through the shared heavy android/mutation slot, with a clean outer environment.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
NAME="zgw-t8-android-$$"
LOCK=/tmp/zigmini-android-gradle.lock
if ! mkdir "$LOCK" 2>/dev/null; then
    printf 'T8 Gradle cache lock is already owned; no competing build started.\n' >&2
    exit 75
fi
cleanup() {
    local status=$?
    trap - EXIT INT TERM ALRM
    docker stop --time 10 "$NAME" >/dev/null 2>&1 || true
    rmdir "$LOCK"
    printf 'T8_CLEANED container=%s lock=released exit=%s\n' "$NAME" "$status"
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 124' ALRM
case "${1:-focused}" in
    app)
        set -- gradle --no-daemon --console=plain :app:testDebugUnitTest --tests 'dev.zigmini.app.HostDocument*' --rerun
        ;;
    focused)
        set -- gradle --no-daemon --console=plain :core:test --tests 'dev.zigmini.core.HostDocument*' --rerun \
            :app:testDebugUnitTest --tests 'dev.zigmini.app.HostDocument*' --rerun
        ;;
    mutation)
        export ZGW_MUTATION_SEED="${2:?new bounded seed required}"
        set -- gradle --no-daemon --console=plain -PzgwMutation :app:testDebugUnitTest \
            --tests 'dev.zigmini.app.HostDocumentMutationTest' --rerun
        ;;
    *)
        printf 'Use focused or mutation SEED.\n' >&2
        exit 2
        ;;
esac
docker run --rm --init --name "$NAME" --platform linux/amd64 --memory 3584m \
    -v "$ROOT/android":/work -v zigmini-android-gradle:/gradle-home \
    -v zigmini-android-m2:/root/.m2 -v zigmini-android-home:/root/.android \
    -e ZGW_MUTATION_SEED -w /work zigmini-android-toolchain "$@"
