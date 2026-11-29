import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Claude のプレビューは空いているポートを PORT で渡してくる。それに従う（勝手に別のポートへずれない）
const port = process.env.PORT ? Number(process.env.PORT) : undefined;

export default defineConfig({
  plugins: [react()],
  server: port ? { port, strictPort: true } : {},
});
