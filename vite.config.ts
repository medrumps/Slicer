import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

const FALLEN_ANGEL_DIR =
  'C:/Program Files/Maxon ZBrush 2026/Lightbox/Projects/FallenAngel/PrintParts_250mm_LD002H';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'serve-fallen-angel-stls',
      configureServer(server) {
        server.middlewares.use('/local-fallen-angel', (req, res, next) => {
          const fileName = decodeURIComponent((req.url || '').replace(/^\/+/, ''));
          if (!fileName || fileName.includes('..') || !fileName.toLowerCase().endsWith('.stl')) {
            return next();
          }
          const fullPath = path.join(FALLEN_ANGEL_DIR, fileName);
          if (!fs.existsSync(fullPath)) {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          res.setHeader('Content-Type', 'application/octet-stream');
          fs.createReadStream(fullPath).pipe(res);
        });
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
