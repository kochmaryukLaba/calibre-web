import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  // Set by hosts that serve the site from a subfolder, such as GitHub Pages
  base: process.env.BASE_PATH || '/',
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three-vendor', test: /node_modules[\\/]three/ },
            { name: 'recharts-vendor', test: /node_modules[\\/](recharts|d3-)/ },
            { name: 'supabase-vendor', test: /node_modules[\\/]@supabase/ },
          ],
        },
      },
    },
  },
});
