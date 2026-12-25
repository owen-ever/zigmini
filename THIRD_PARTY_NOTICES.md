# Third-party notices

zigmini itself is licensed under the Apache License 2.0 (see `LICENSE`), except for the omo-ai engine patches
and engine source snapshots listed in `NOTICE`, which stay under the Sustainable Use License 1.0. The components
below keep their own licenses.

## Downloaded at setup

- **omo-ai** (oh-my-openagent) - Sustainable Use License 1.0. `zigmini setup` downloads a pinned build and
  checks its hash. zigmini makes that build from the changed source. It is a modified version of omo-ai,
  carries a prominent notice that it has been modified, and holds the licenses of omo-ai and Senpi. Source: https://github.com/code-yeongyu/oh-my-openagent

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
- **qrcode-generator** 1.4.4 - MIT License, Copyright (c) 2009 Kazuhiko Arase (`qrcode.js`, unmodified; `qrcode.d.ts` is its
  declaration file adapted to a module). The word "QR Code" is a registered trademark of DENSO WAVE INCORPORATED. The web
  settings and `zigmini setup`/`zigmini pair` draw the device enrollment QR with it.
