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
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Barakah Group IMS',
        short_name: 'Barakah IMS',
        description: 'Inventory management for Barakah Valves, Iron Spring and Stable Way',
        theme_color: '#0f1f3d',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/',
        id: 'https://www.barakahims.com/',
        scope: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
        shortcuts: [
          { name: 'Scan a product', url: '/?scan=1', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'Stock count', url: '/stock-count', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
          { name: 'New quotation', url: '/quotations?new=1', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        globIgnores: ['**/og-image.png'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        // Never cache Supabase API responses — data must always be live
        runtimeCaching: [],
      },
    }),
  ],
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
