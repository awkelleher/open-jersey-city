import { objectTiles } from './scripts/object_tiles.mjs';
import { intake } from './scripts/intake.mjs';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins:[objectTiles(),intake()],
  define:{'import.meta.env.VITE_FIELD_INBOX':'false'},
  base: './',
  server: { port: 5173, host: '127.0.0.1' },
  preview: {
    port: 4173, host: '127.0.0.1',
    allowedHosts: ['127.0.0.1', 'localhost'],
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
