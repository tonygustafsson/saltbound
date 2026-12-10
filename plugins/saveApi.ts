import type { Plugin } from 'vite';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

const DATA_DIR = resolve(import.meta.dirname, '..', 'public', 'data');
const SAFE_PATH = /^[a-z0-9_\-]+(\/[a-z0-9_\-]+)*\.json$/i;

function inside(path: string): string | null {
  if (!SAFE_PATH.test(path)) return null;
  const full = resolve(DATA_DIR, path);
  return full.startsWith(DATA_DIR + sep) ? full : null;
}

function readBody(req: NodeJS.ReadableStream): Promise<string> {
  return new Promise((ok, fail) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => ok(body));
    req.on('error', fail);
  });
}

/** Dev-only API used by the editor to write JSON files into public/data. */
export function saveApi(): Plugin {
  return {
    name: 'saltbound-save-api',
    apply: 'serve',
    configureServer(server) {
      // Serve data files straight from disk. Vite only knows the public files that
      // existed when it started, so new maps would otherwise 404 until a restart.
      server.middlewares.use('/data', async (req, res, next) => {
        const full = inside(decodeURIComponent(new URL(req.url ?? '', 'http://x').pathname.slice(1)));
        if (req.method !== 'GET' || !full) return next();
        try {
          const body = await readFile(full);
          res.setHeader('content-type', 'application/json');
          res.setHeader('cache-control', 'no-store');
          res.end(body);
        } catch {
          next();
        }
      });
      server.middlewares.use('/api/save', async (req, res) => {
        try {
          if (req.method !== 'POST') throw new Error('POST only');
          const { path, data } = JSON.parse(await readBody(req));
          const full = inside(String(path));
          if (!full) throw new Error(`Refused path: ${path}`);
          await mkdir(dirname(full), { recursive: true });
          await writeFile(full, JSON.stringify(data, null, 1) + '\n');
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: String(e) }));
        }
      });
      server.middlewares.use('/api/list', async (req, res) => {
        const dir = new URL(req.url ?? '', 'http://x').searchParams.get('dir') ?? '';
        const full = resolve(DATA_DIR, dir);
        if (!/^[a-z0-9_\-]*$/i.test(dir) || !full.startsWith(DATA_DIR)) {
          res.statusCode = 400;
          return res.end('[]');
        }
        const files = await readdir(full).catch(() => [] as string[]);
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(files.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))));
      });
    },
  };
}
