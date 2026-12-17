import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(viteConfig, defineConfig({
  test: {
    setupFiles: ['./src/test/setup.ts'],
    // The Companion module has its own tests (node --test, run with npm test in companion-module)
    exclude: [...configDefaults.exclude, 'companion-module/**'],
  },
}));
