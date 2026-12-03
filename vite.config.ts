import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const runtime = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process;
const appVersion = runtime?.env.npm_package_version || '1.1.0';
const buildId = (runtime?.env.GITHUB_SHA || 'dev').slice(0, 7);

export default defineConfig({
  base: './',
  server: { host: '0.0.0.0', allowedHosts: true },
  preview: { host: '0.0.0.0', allowedHosts: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500
  },
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __BUILD_ID__: JSON.stringify(buildId)
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        name: 'VOLT City — Симулятор троллейбуса',
        short_name: 'VOLT City',
        description: 'Реалистичный 3D-симулятор водителя троллейбуса',
        theme_color: '#0b1518',
        background_color: '#0b1518',
        display: 'standalone',
        orientation: 'landscape',
        start_url: './',
        scope: './',
        lang: 'ru',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        clientsClaim: true,
        skipWaiting: true,
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,jpeg,hdr,glb,woff2}'],
        globIgnores: ['icons/**/*'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true
      }
    })
  ]
});
