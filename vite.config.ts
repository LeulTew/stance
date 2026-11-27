/// <reference types="vitest/config" />
import fs from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Tests only: Convex Auth's password hasher imports its .wasm file as a compiled module, which
 * Convex's bundler provides on the server. This gives the in-memory test backend the same thing.
 */
function wasmModules(): Plugin {
  return {
    name: 'test-wasm-modules',
    enforce: 'pre',
    apply: () => Boolean(process.env.VITEST),
    load(id) {
      const file = id.split('?')[0];
      if (!file.endsWith('.wasm')) return null;
      const b64 = fs.readFileSync(file).toString('base64');
      return `export default new WebAssembly.Module(Uint8Array.from(atob(${JSON.stringify(b64)}), (c) => c.charCodeAt(0)));`;
    },
  };
}

export default defineConfig({
  plugins: [wasmModules(), react(), tailwindcss()],
  test: {
    // convex-test and the Convex Auth test helpers ship source that Vite must transform.
    server: { deps: { inline: ['convex-test', '@convex-dev/auth', 'password-hash-wasm'] } },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-dom/client', 'scheduler', 'react-router-dom'],
          motion: ['motion'],
          icons: ['@hugeicons/react', '@hugeicons/core-free-icons'],
          convex: ['convex/react', '@convex-dev/auth/react'],
          compression: ['lz-string'],
          notifications: ['sonner'],
          numbers: ['@number-flow/react'],
        },
      },
    },
  },
});
