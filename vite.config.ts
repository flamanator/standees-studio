import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icono.svg'],
      manifest: {
        name: 'Standees Studio',
        short_name: 'Standees',
        description: 'Busca fotos de cuerpo completo, recórtalas con IA y arma mini standees para imprimir.',
        lang: 'es-MX',
        theme_color: '#ff8fb8',
        background_color: '#fff4f7',
        display: 'standalone',
        start_url: '.',
        icons: [{ src: 'icono.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            // Modelos de IA: se descargan una vez y quedan guardados en el dispositivo.
            urlPattern: ({ url }) =>
              url.pathname.includes('/vendor/') ||
              url.hostname === 'staticimgly.com' ||
              url.hostname === 'storage.googleapis.com',
            handler: 'CacheFirst',
            options: { cacheName: 'modelos-ia', expiration: { maxEntries: 80 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
    }),
  ],
  test: { environment: 'node' },
})
