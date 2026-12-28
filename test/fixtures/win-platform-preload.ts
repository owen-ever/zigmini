// Improvement 700: Bun preloads this file so a child process on a Mac takes the Windows branches (process.platform win32, x64).
// The file system and the commands stay those of the Mac: it proves branches and imports, not Windows itself.
Object.defineProperty(process, "platform", { value: "win32" });
Object.defineProperty(process, "arch", { value: "x64" });
