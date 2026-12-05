import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    rolldownOptions: {
      input: ['index.html', 'reading-test.html'],
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
