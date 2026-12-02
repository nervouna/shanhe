import { defineConfig } from 'vitest/config';

export default defineConfig({
  // relative, so that the build runs from any path: a domain's root or a project page under /shanhe/
  base: './',
  build: {
    target: 'es2023',
    rolldownOptions: {
      output: {
        // Three.js in a file of its own: it is fetched beside the game's code and changes only with an upgrade
        codeSplitting: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] },
      },
    },
    // the Three.js chunk is about 1.1 MB however it is cut
    chunkSizeWarningLimit: 1200,
  },
  test: {
    include: ['src/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
    maxWorkers: 2,
  },
});
