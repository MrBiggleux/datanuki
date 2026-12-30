/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { licensesPlugin } from './scripts/lib/notices';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Kit du Bestiaire (sous-module `vendor/bestiaire`, docs/ARCHITECTURE.md) : paquets
// `@bestiaire/*` lus depuis leurs sources.
const kit = fileURLToPath(new URL('./vendor/bestiaire/packages', import.meta.url));

// Tauri attend un port fixe ; TAURI_DEV_HOST sert au développement sur mobile/réseau.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), licensesPlugin()],
  resolve: {
    alias: [{ find: /^@bestiaire\/([^/]+)$/, replacement: `${kit}/$1/src/index.ts` }],
    // Une seule copie de React, celle de l'application.
    dedupe: ['react', 'react-dom'],
  },
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/target/**', '**/vendor/bestiaire/target/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: 'es2022',
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    // Application de bureau : les fichiers sont lus en local, un gros module n'est pas un souci
    // (CodeMirror et les dialectes SQL en font l'essentiel).
    chunkSizeWarningLimit: 1500,
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    // Palettes lues par lib/themes.test.ts (contrastes des thèmes « Saisons ») ; les autres
    // styles sont ignorés.
    css: { include: /themes\.css/ },
  },
});
