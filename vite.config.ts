import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8'));

export default defineConfig({
  plugins: [react()],
  // The version shown in the app (the updater compares against package.json too)
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  base: './', // Relative asset paths for Electron's file:// loading
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      // The app, and the browser dashboard the bridge serves at /dashboard
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
        dashboard: path.resolve(import.meta.dirname, 'dashboard.html'),
      },
      output: {
        // React rarely changes and is the bulk of the bundle; keep it in its own chunk
        codeSplitting: {
          groups: [{ name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ }],
        },
      },
    },
  },
  server: {
    port: 5173,
  },
});
