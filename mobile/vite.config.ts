import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { computeMobileBundleVersion } from '../scripts/mobile-ota-hash.mjs';

const bundleVersion = computeMobileBundleVersion(path.resolve(__dirname, '..'));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __HV_MOBILE_BUNDLE_VERSION__: JSON.stringify(bundleVersion),
  },
  server: {
    port: 5174,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
});
