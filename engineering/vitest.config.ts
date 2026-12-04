import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({ resolve: { alias: {'@waypoint/router': fileURLToPath(new URL('./src/router/index.ts', import.meta.url)),'@waypoint/shared': fileURLToPath(new URL('./src/shared/index.ts', import.meta.url)),'@waypoint/providers': fileURLToPath(new URL('./src/providers/index.ts', import.meta.url))} }, test: { include: ['src/**/*.test.ts'], maxWorkers: 1 } });
