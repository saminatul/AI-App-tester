import path from 'node:path';
import { defineConfig } from 'vitest/config';

const alias = {
  '@ai-tester/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
  '@ai-tester/analyzers': path.resolve(__dirname, 'packages/analyzers/src/index.ts'),
  '@ai-tester/agent': path.resolve(__dirname, 'packages/agent/src/index.ts'),
  '@ai-tester/testgen': path.resolve(__dirname, 'packages/testgen/src/index.ts'),
  '@ai-tester/reporters': path.resolve(__dirname, 'packages/reporters/src/index.ts'),
  '@ai-tester/integrations': path.resolve(__dirname, 'packages/integrations/src/index.ts'),
};

export default defineConfig({
  resolve: { alias },
  test: {
    environment: 'node',
    testTimeout: 180000,
    hookTimeout: 30000,
    include: ['packages/**/*.test.ts', 'tests/**/*.test.ts'],
  },
});
