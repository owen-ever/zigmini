import { guardSpawn } from "./fixtures/isolated-home.ts";

// Loaded by bunfig.toml before every `bun test` file. Bug 255: a test that would start a gateway or a bridge on the
// installed gateway's home (~/.zigmini or the legacy home) fails before the child starts.
Object.assign(Bun, { spawn: guardSpawn(Bun.spawn), spawnSync: guardSpawn(Bun.spawnSync) });
