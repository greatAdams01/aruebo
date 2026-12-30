import { toNodeHandler } from 'better-auth/node';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { createAccounts } from './server/accounts.js';

const at = path => fileURLToPath(new URL(path, import.meta.url));

/** Answers /api beside the game. See docs/server.md. */
function api(env) {
  const answer = toNodeHandler(createAccounts({ env }));
  const use = ({ middlewares }) => {
    middlewares.use((request, response, next) => (request.url.startsWith('/api/') ? answer(request, response) : next()));
  };
  return { name: 'aruebo-api', configureServer: use, configurePreviewServer: use };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, at('.'), '');
  return {
    base: './',
    plugins: env.TURSO_DATABASE_URL ? [api(env)] : [],
    build: { rolldownOptions: { input: ['index.html', 'privacy.html'].map(at) } },
    server: { host: '127.0.0.1', port: 4177, strictPort: true, fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '*.db', '*.db-*'] } },
    preview: { host: '127.0.0.1', port: 4178, strictPort: true },
  };
});
