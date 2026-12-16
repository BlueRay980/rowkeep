# Vendored files

Rowkeep serves these third-party files itself, so the app never loads code or fonts from another site. They were taken unchanged from the npm registry with `npm pack` on 2026-12-16. `tools/check-local.mjs` checks each against the SHA-256 below.

| File | From | Licence | SHA-256 |
| --- | --- | --- | --- |
| `tesseract-5.1.1/tesseract.min.js` | `tesseract.js@5.1.1` `dist/` | Apache-2.0 | `a8e29918d098b2b06e1012bdaeffb4aec0445c5d5654709023e0bd1f442a80e8` |
| `tesseract-5.1.1/worker.min.js` | `tesseract.js@5.1.1` `dist/` | Apache-2.0 | `aca1229639fc9907d86f96e825955a2b7c5716d17f3bc3acd71f9c7ab66181fc` |
| `tesseract-5.1.1/tesseract-core-simd-lstm.wasm.js` | `tesseract.js-core@5.1.1` | Apache-2.0 | `ce20eda9533cbed1e6c2b4276fbae1e0adc61b6754b5513084be601787b457cf` |
| `tesseract-5.1.1/tesseract-core-lstm.wasm.js` | `tesseract.js-core@5.1.1` (phones without WebAssembly SIMD) | Apache-2.0 | `8f04aa0cc81e7bde33f80e92fa01a7a665f0b4884d098acf5de9c7104a11dfaa` |
| `tesseract-5.1.1/lang/eng.traineddata.gz` | `@tesseract.js-data/eng@1.0.0` `4.0.0_best_int/` | MIT (Tesseract data: Apache-2.0) | `45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91` |
| `fonts/space-grotesk-latin-500-normal.woff2` | `@fontsource/space-grotesk@5.2.10` | SIL OFL 1.1 | `1b1a8131d9edf975d9decee81e2f2bf504812f7a4f498e5500f28a613e22e64c` |
| `fonts/space-grotesk-latin-700-normal.woff2` | `@fontsource/space-grotesk@5.2.10` | SIL OFL 1.1 | `35f8aec56cfd5cbfdb03cc68733a54a0b05bb3617ffcd5fd332badc0b045ca55` |

The licence texts are next to the files.

## Updating Tesseract

Put the new version in a new folder (for example `tesseract-5.2.0/`), never over the old one: the service worker caches everything under `vendor/` for good, keyed by path. Then change `OCR_BASE` in `app.js`, the hashes here and in `tools/check-local.mjs`, and bump `VERSION` in `sw.js`.
