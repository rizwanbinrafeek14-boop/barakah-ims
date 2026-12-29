import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon-32.png', 'apple-touch-icon.png', 'brand/*.png'],
      manifest: {
        name: 'Barakah Group IMS',
        short_name: 'Barakah IMS',
        description: 'Inventory management for Barakah Valves, Iron Spring and Stable Way',
        theme_color: '#111111',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/',
        id: 'https://www.barakahims.com/',
        scope: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Scan a product', url: '/?scan=1', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Stock count', url: '/stock-count', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'New quotation', url: '/quotations?new=1', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        // Notifications (public/push-sw.js) run inside the generated service worker.
        importScripts: ['push-sw.js'],
        navigateFallback: '/index.html',
        // Only the app's own pages fall back to the app shell. Public pages (/about/, /llms.txt, …) and missing URLs go to the server.
        // Keep in step with the routes in src/App.tsx and public/.htaccess.
        navigateFallbackAllowlist: [
          /^\/(\?.*)?$/,
          /^\/(products|catalogue|catalogue-print|movements|low-stock|analysis|chat|calls|enquiries|rfqs|shop|cart|quotations|customers|purchase-orders|suppliers|documents|photos|pdf-tools|weight-calculator|reports|insights|activity|product-editor|users|settings|labels|stock-count|invoices|more|sheet)(\/.*)?$/,
        ],
        globIgnores: ['**/og-image.png', '**/letterheads/**', '**/ocr/**', '**/pdf.worker*'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // Never cache Supabase API responses — data must always be live
        runtimeCaching: [],
      },
    }),
  ],
  // Module workers, so the PDF engine's worker (an ES module) is bundled as-is.
  worker: { format: 'es' },
  server: { fs: { allow: ['..'] } },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes('node_modules/xlsx')) return 'xlsx';
          if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) return 'charts';
          if (id.includes('node_modules/@supabase')) return 'supabase';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
