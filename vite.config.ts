import { defineConfig } from 'vitest/config';

/**
 * Test files with wall-clock limits (calibrate under 150 ms, a runaway sim step
 * under 8 ms, 400 live shots under 2 ms a step, the matcher under 200 ms). They run in a second group, after every
 * other file has finished, one file at a time, so parallel test files cannot
 * starve them of CPU. The limits themselves are unchanged.
 */
const TIMED = ['tests/balance/range.test.ts', 'tests/sim/caps.test.ts', 'tests/sim/perf.test.ts', 'tests/interpret/matcher.test.ts'];

export default defineConfig({
  build: {
    rolldownOptions: {
      input: ['index.html', 'reading-test.html'],
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['tests/**/*.test.ts'], exclude: TIMED, sequence: { groupOrder: 0 } },
      },
      {
        extends: true,
        test: { name: 'timed', include: TIMED, fileParallelism: false, sequence: { groupOrder: 1 } },
      },
    ],
  },
});
