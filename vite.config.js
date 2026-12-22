import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// O frontend fica em web/ e é compilado para dist/, servido pelo Express (R1).
// O proxy só vale para desenvolvimento local (npm run dev:web); em produção não há proxy.
export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.PORT || 8080}` } },
});
