import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

const apiTarget = process.env.VITE_API_TARGET ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // C'est la page qui décide quand activer une nouvelle version (voir components/UpdatePrompt.tsx),
      // pour qu'une séance en cours de saisie ne soit jamais interrompue par un rechargement silencieux.
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'KORVYXA — Suivi sportif',
        short_name: 'KORVYXA',
        description: 'Suivi de musculation, cardio, composition corporelle, nutrition et récupération.',
        lang: 'fr',
        dir: 'ltr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#161617',
        theme_color: '#161617',
        categories: ['health', 'fitness', 'sports'],
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Démarrer une séance', short_name: 'Séance', url: '/entrainement?nouveau=1' },
          { name: 'Ajouter une pesée', short_name: 'Pesée', url: '/corps?nouveau=1' },
        ],
      },
      workbox: {
        // Pré-cache de toute la structure de l'app : chaque écran fonctionne hors ligne après la première visite.
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,webp,woff2}'],
        navigateFallback: '/index.html',
        // Les appels API ne sont jamais servis depuis le cache : les données vivent dans IndexedDB et sont synchronisées.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
      },
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: { '/api': { target: apiTarget, changeOrigin: false } },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
