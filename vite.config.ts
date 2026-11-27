import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-dom/client', 'scheduler', 'react-router-dom'],
          motion: ['motion'],
          icons: ['@hugeicons/react', '@hugeicons/core-free-icons'],
          supabase: ['@supabase/supabase-js'],
          compression: ['lz-string'],
          notifications: ['sonner'],
          numbers: ['@number-flow/react'],
        },
      },
    },
  },
});
