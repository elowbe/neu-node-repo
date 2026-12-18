import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalog, edit, libraryChanges, readAsset } from './repository.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript',
  '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.neu': 'application/octet-stream'
};

function neuLibrary() {
  const home = homedir();
  const base = process.platform === 'darwin' ? join(home, 'Library/Application Support/Neu')
    : process.platform === 'win32' ? join(process.env.APPDATA || join(home, 'AppData/Roaming'), 'Neu')
    : join(process.env.XDG_DATA_HOME || join(home, '.local/share'), 'neu');
  let pointer;
  try { pointer = readFileSync(join(base, 'location.txt'), 'utf8').trim(); } catch { /* Default root */ }
  return join(process.env.NEU_HOME || pointer || base, 'library');
}

async function upload(form, key) {
  const file = form.get(key);
  if (!file) return null;
  if (key === 'graph' && !file.name?.toLowerCase().endsWith('.neu')) throw new Error('Choose a .neu file.');
  return Buffer.from(await file.arrayBuffer());
}

export function createEditor(dir = root, library = neuLibrary()) {
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + server.address().port;
    const origin = 'http://' + host;
    function send(code, data, type = 'application/json; charset=utf-8') {
      res.writeHead(code, {
        'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
        'Cache-Control': type.startsWith('image/') ? 'private, max-age=600' : 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      });
      res.end(Buffer.isBuffer(data) ? data : JSON.stringify(data));
    }
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) {
      return send(403, { error: 'Only the local editor can access this repository.' });
    }
    try {
      const path = new URL(req.url, origin).pathname;
      if (req.method === 'GET') {
        if (path === '/api/catalog') return send(200, { name: basename(dir), entries: catalog(dir) });
        if (path === '/api/library') return send(200, libraryChanges(library, catalog(dir)));
        const asset = path.match(/^\/(files|library)\/([^/]+)$/);
        if (asset) {
          const name = decodeURIComponent(asset[2]);
          if (asset[1] === 'library' && !name.endsWith('.neu')) throw new Error('Choose a Neu graph.');
          const bytes = readAsset(asset[1] === 'library' ? library : dir, name);
          if (name.endsWith('.neu')) res.setHeader('Content-Disposition', 'attachment');
          return send(200, bytes, types[extname(name)]);
        }
        const name = path === '/' ? 'index.html' : path.slice(1);
        if (['index.html', 'editor.css', 'editor.mjs', 'graph.mjs', 'art.mjs', 'neu.png'].includes(name)) {
          return send(200, readFileSync(join(here, name)), types[extname(name)]);
        }
      }
      if (req.method === 'POST' && path === '/api/edit') {
        if (req.headers.origin !== origin || req.headers['x-neu-editor'] !== '1') {
          return send(403, { error: 'Open the editor locally to save changes.' });
        }
        const size = Number(req.headers['content-length']);
        if (!Number.isSafeInteger(size) || size > 100 * 1024 * 1024) {
          return send(413, { error: 'Choose files totaling less than 100 MB.' });
        }
        const form = await new Request(origin, {
          method: 'POST', headers: req.headers, body: req, duplex: 'half'
        }).formData();
        edit(dir, JSON.parse(form.get('change')), await upload(form, 'graph'), await upload(form, 'image'));
        return send(200, { ok: true });
      }
      send(404, { error: 'File not found.' });
    } catch (error) {
      send(400, { error: error.message });
    }
  });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const entries = catalog(root);
    for (const entry of entries) {
      for (const message of [...entry.errors, ...entry.warnings]) console.log(entry.stem + ' — ' + message);
    }
    const failed = entries.filter(entry => entry.errors.length).length;
    console.log(`${entries.length} listings, ${failed} with errors, ${entries.filter(e => e.graph?.localPaths).length} containing local paths.`);
    if (failed) process.exitCode = 1;
  } else {
    const server = createEditor();
    server.listen(0, '127.0.0.1', () => {
      const url = 'http://127.0.0.1:' + server.address().port;
      console.log(`Open ${url} to edit ${root}\nPress Control-C to stop the editor.`);
      if (process.argv.includes('--open')) {
        execFile('/usr/bin/open', [url], error => { if (error) console.error(error.message); });
      }
    });
  }
}
