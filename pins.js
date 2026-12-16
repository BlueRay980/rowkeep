/* SHA-256 of every pinned third-party file, the one table all three checks read:
   - tools/check-local.mjs, before a push (the files on disk)
   - sw.js, on the phone (what the server sent, before it is cached or used)
   - app.js, as the integrity attribute on the text reader's script element
   Update a hash only after checking the new file against its published source (vendor/README.md). */
self.ROWKEEP_PINS = {
  'vendor/tesseract-5.1.1/tesseract.min.js': 'a8e29918d098b2b06e1012bdaeffb4aec0445c5d5654709023e0bd1f442a80e8',
  'vendor/tesseract-5.1.1/worker.min.js': 'aca1229639fc9907d86f96e825955a2b7c5716d17f3bc3acd71f9c7ab66181fc',
  'vendor/tesseract-5.1.1/tesseract-core-simd-lstm.wasm.js': 'ce20eda9533cbed1e6c2b4276fbae1e0adc61b6754b5513084be601787b457cf',
  'vendor/tesseract-5.1.1/tesseract-core-lstm.wasm.js': '8f04aa0cc81e7bde33f80e92fa01a7a665f0b4884d098acf5de9c7104a11dfaa',
  'vendor/tesseract-5.1.1/lang/eng.traineddata.gz': '45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91',
  'vendor/fonts/space-grotesk-latin-500-normal.woff2': '1b1a8131d9edf975d9decee81e2f2bf504812f7a4f498e5500f28a613e22e64c',
  'vendor/fonts/space-grotesk-latin-700-normal.woff2': '35f8aec56cfd5cbfdb03cc68733a54a0b05bb3617ffcd5fd332badc0b045ca55'
};
