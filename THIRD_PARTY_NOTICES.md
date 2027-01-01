# Third-party notices

zigmini itself is licensed under the Apache License 2.0 (see `LICENSE`), except for the omo-ai engine patches
and engine source snapshots listed in `NOTICE`, which stay under the Sustainable Use License 1.0. The components
below keep their own licenses.

## Downloaded at setup

- **omo-ai** (oh-my-openagent) - Sustainable Use License 1.0. `zigmini setup` downloads a pinned build and
  checks its hash. zigmini makes that build from the changed source. It is a modified version of omo-ai,
  carries a prominent notice that it has been modified, and holds the licenses of omo-ai and Senpi. Source: https://github.com/code-yeongyu/oh-my-openagent
- **Bun** - MIT License, with parts under other licenses (https://bun.com/docs/project/license). The two installation files
  in `installer/` download it from its GitHub releases when the computer has none that is new enough, unmodified, and check its hash.
- **Git** - GNU General Public License 2.0. Only when the computer has no Git that works, `zigmini setup` downloads one into zigmini's
  own folder, unmodified, and checks its size and hash. zigmini starts it as a program of its own.
  - Windows: PortableGit of **Git for Windows**. It also holds Bash and other programs under their own licenses. Source: https://github.com/git-for-windows/git
  - Mac: **dugite-native** of GitHub Desktop, which also holds Git LFS and the Git Credential Manager (MIT License). Source: https://github.com/desktop/dugite-native

## Runtime dependencies of the engine

- **@code-yeongyu/senpi**, **@code-yeongyu/senpi-agent-core**, **@code-yeongyu/senpi-ai** - MIT License.
  They are installed together with omo-ai.

## Bundled in `web/vendor`

Versions are listed in `web/vendor/VERSIONS.txt`.

- **marked** 18.0.14 - MIT License.
- **DOMPurify** 3.4.16 - MPL-2.0 OR Apache-2.0 (zigmini uses it under Apache-2.0).
- **onnxruntime-web** 1.30.0 - MIT License (`ort.wasm.min.js`, `ort-wasm-simd-threaded.mjs`, `ort-wasm-simd-threaded.wasm`).
- **Silero VAD** v5 (`silero_vad_v5.onnx`) - MIT License, Copyright (c) Silero Team.
- **@ricky0123/vad-web** 0.0.31 - ISC License (`vad.bundle.min.js`, `vad.worklet.bundle.min.js`).
- **three** 0.186.1 - MIT License, Copyright (c) 2010-2026 three.js authors (`three.points.min.js`; license text in `three.LICENSE.txt`).
- **Lucide** 1.96.0 - ISC License, Copyright (c) 2026 Lucide Icons and Contributors; some of its icons come from Feather, MIT License,
  Copyright (c) 2013-present Cole Bemis (license text in `lucide.LICENSE.txt`). `web/icons.css` and the Android app draw their icons from it.
- **qrcode-generator** 1.4.4 - MIT License, Copyright (c) 2009 Kazuhiko Arase (`qrcode.js`, unmodified; `qrcode.d.ts` is its
  declaration file adapted to a module). The word "QR Code" is a registered trademark of DENSO WAVE INCORPORATED. The web
  settings and `zigmini setup`/`zigmini pair` draw the device enrollment QR with it.
- **Pretendard** 1.3.9 - SIL Open Font License 1.1, Copyright (c) 2021 Kil Hyung-jin, with Reserved Font Name Pretendard
  (`pretendard-1.3.9/`: the official variable font `PretendardVariable.woff2` and its CSS, unmodified; license text in `pretendard-1.3.9/LICENSE.txt`).
  The Android app ships `dist/public/variable/PretendardVariable.ttf` of the same release, unmodified, under `android/`.
