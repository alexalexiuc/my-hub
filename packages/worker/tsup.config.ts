import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'run-task': 'scripts/run-task.ts',
    'maintenance-notice': 'scripts/maintenance-notice.ts',
    'inactive-users': 'scripts/inactive-users.ts',
  },
  format: ['esm'],
  target: 'node22',
  clean: true,
  sourcemap: true,
});
