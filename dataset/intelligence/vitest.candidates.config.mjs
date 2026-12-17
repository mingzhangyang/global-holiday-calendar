// Vitest configuration for the H2.7F surface consistency gate only. It is
// deliberately outside the default `npm test` include pattern; the gate needs
// H27F_SURFACE_SPEC naming a candidate's built data directory and events.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('../../', import.meta.url)),
  test: { include: ['dataset/intelligence/candidate-surfaces.check.mjs'], testTimeout: 60000 }
});
