#!/usr/bin/env bash
# Work 270511de: Docker Desktop stops its engine after 5 minutes without a container, and then answers "No such image" for an
# image that is there (known bug in docs/patch-notes-next.md). Starting a container wakes it; asking for the image does not.
# Call this inside the heavy slot, right before the build. With arguments it then runs them: wait-toolchain.sh ./android/build.sh test
docker run --rm --platform linux/amd64 --entrypoint true zigmini-android-toolchain || { echo "TOOLCHAIN_MISSING"; exit 1; }
echo "TOOLCHAIN_AWAKE $(date +%H:%M:%S)"
[ $# -eq 0 ] || exec "$@"
