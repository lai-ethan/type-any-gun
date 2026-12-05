import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    rolldownOptions: {
      // The game page (index.html) joins this list once it exists.
      input: ['reading-test.html'],
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
