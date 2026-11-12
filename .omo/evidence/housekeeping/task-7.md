# Task 7 - Docker image and build cache collectors

Plan: .omo/plans/housekeeping.md todo 7 (collector rows `docker-image`, `docker-build-cache`).
Branch: feat/housekeeping-t7 (worktree ~/Developer/zigmini-gateway-wt/housekeeping-t7), base 597b438d.

## Change
- `src/housekeeping/collectors/docker-image.ts`: collector `docker-image` (gc, triggers web_open/doctor, operator, irreversible).
  - The deps are `{installKind, run, now}`. `run(args)` executes `docker` with an argument array and no shell (`systemDockerRun` = `Bun.spawn(["docker", ...args])`). It returns `null` when the CLI is not on PATH.
  - `find`: lists nothing unless the install is npm and `docker info` exits 0. It runs `docker images zigmini-gateway --format '{{json .}}'` and skips the tags `dev`, `previous`, `<none>`, plus any tag that is not a valid docker tag.
  - `judge` keeps the image (`keep`) in each of these cases: a protected tag, docker unavailable, `docker images` failing, the tag now pointing at another image id or gone (`image_changed`), `docker ps -a --filter ancestor=<id> -q` failing, or that command printing anything (`in_use`). Otherwise it returns `act` with evidence `{tag, imageId, containers: 0}`.
  - `act`: `docker image rm zigmini-gateway:<tag>` (never `-f`), method `docker_rmi`; a non-zero exit returns `ok:false` with stderr.
- `src/housekeeping/collectors/docker-build-cache.ts`: collector `docker-build-cache`, info only. `find` returns one candidate with `bytes` from the `Build Cache` row of `docker system df --format '{{json .}}'`. `judge` always returns `keep` / `shared_with_other_projects`. `act` never calls docker and returns `ok:false, error:"info_only"`.
- Not changed, as instructed: registry.ts, src/gc.ts, src/main.ts. Registration and wiring of the real runner belong to todo 5.

## Verification (TDD)
- RED: before the collectors existed, `bun test test/unit/housekeeping-docker.test.ts` failed with "Cannot find module ../../src/housekeeping/collectors/docker-build-cache.ts" (0 pass, 1 fail).
- GREEN: `env -i HOME=~ PATH=... USER=... LOGNAME=... SHELL=/bin/zsh TMPDIR=... LANG=en_US.UTF-8 bun test test/unit/housekeeping-docker.test.ts` gave 12 pass, 0 fail, 41 expect() calls.
- `bun run typecheck` (`tsc --noEmit`) exited 0.
- Tests use a fake `DockerRun` that only records argument arrays. They never start the real docker. No `docker image rm` or `builder prune` was run on this Mac.

## QA scenarios (plan)
- Happy path: the stale tag `old` was removed through `engine.clean` with `docker image rm zigmini-gateway:old`, and the audit shows one line, `docker-image docker_rmi ok`.
- Failure path: the image used by a stopped container (`ps -a` returns a container id) is kept with `in_use`. The build cache, picked by id and by collector, is kept with `shared_with_other_projects`, and no audit act line is written for it.

## Not run
- `test:all` and `test:mutation` were not run, per the task instructions. Mutation guards belong to todo 15.
