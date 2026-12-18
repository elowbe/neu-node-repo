import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { draft, inspectGraph } from './graph.mjs';
import { catalog, edit, libraryChanges, readAsset } from './repository.mjs';
import { createEditor } from './server.mjs';

function folder(t) {
  const path = mkdtempSync(join(tmpdir(), 'neu-editor-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

const graph = Buffer.from('{"nodes":[{"id":1,"class":"com.loom.graph.nodes.ModuleInputNode","properties":{"label":"seed"}}]}');
const empty = Buffer.from('{"nodes":[]}');
const png = readFileSync(new URL('./neu.png', import.meta.url));
const info = { ...draft('seed', inspectGraph(graph.toString())), author: 'Test', dependencies: ['comfyui'], extra: 'preserve' };
const create = { action: 'save', original: null, stem: 'seed.2', info };
const change = entry => ({ ...create, original: entry.stem, stem: entry.stem, revision: entry.revision, info: entry.info });

test('imports, edits, renames and removes a dotted stem with its preview and companion video', t => {
  const dir = folder(t);
  edit(dir, create, graph, png);
  writeFileSync(join(dir, 'seed.2.mp4'), 'video');
  const [entry] = catalog(dir);
  assert.equal(entry.preview, 'png');
  assert.deepEqual(entry.graph.inputs, ['seed']);
  assert.deepEqual(entry.info, info);
  const updated = { ...info, featured: true, 'markdown-readme': '# Test\n\nExample' };
  edit(dir, { ...change(entry), stem: 'renamed', info: updated });
  assert.deepEqual(readdirSync(dir).sort(), ['renamed.info', 'renamed.mp4', 'renamed.neu', 'renamed.png']);
  assert.deepEqual(readAsset(dir, 'renamed.neu'), graph);
  assert.deepEqual(readAsset(dir, 'renamed.png'), png);
  assert.deepEqual(catalog(dir)[0].info, updated);
  edit(dir, { ...change(catalog(dir)[0]), clearPreview: true }, empty);
  assert.deepEqual(readAsset(dir, 'renamed.neu'), empty);
  assert.deepEqual(readdirSync(dir).sort(), ['renamed.info', 'renamed.mp4', 'renamed.neu']);
  edit(dir, { ...change(catalog(dir)[0]), action: 'delete' });
  assert.deepEqual(readdirSync(dir), []);
});

test('invalid input and conflicts leave the original pair untouched', t => {
  const dir = folder(t);
  edit(dir, create, graph, png);
  const request = change(catalog(dir)[0]);
  assert.throws(() => edit(dir, { ...request, stem: '../bad' }), /file name/);
  assert.throws(() => edit(dir, { ...request, info: { ...info, dependencies: 'x' } }), /list/);
  assert.throws(() => edit(dir, request, Buffer.from('{}')), /nodes/);
  assert.throws(() => edit(dir, request, null, Buffer.from('text')), /preview/);
  assert.throws(() => edit(dir, create, empty), /already exist/);
  writeFileSync(join(dir, 'other.gif'), 'other');
  assert.throws(() => edit(dir, { ...request, stem: 'OTHER' }), /already exist/);
  assert.deepEqual(catalog(dir)[0].info, info);
  assert.deepEqual(readAsset(dir, 'seed.2.neu'), graph);
  assert.deepEqual(readAsset(dir, 'seed.2.png'), png);
  writeFileSync(join(dir, 'seed.2.info'), '{}');
  assert.throws(() => edit(dir, request), /changed on disk/);
  assert.throws(() => edit(dir, { ...request, action: 'delete' }), /changed on disk/);
  assert.equal(readFileSync(join(dir, 'seed.2.info'), 'utf8'), '{}');
});

test('reports duplicate and empty graphs, and repairs missing or broken pairs', t => {
  const dir = folder(t);
  writeFileSync(join(dir, 'a.neu'), empty);
  writeFileSync(join(dir, 'b.neu'), empty);
  writeFileSync(join(dir, 'b.info'), '{');
  writeFileSync(join(dir, 'c.info'), JSON.stringify(info));
  const [a, b, c] = catalog(dir);
  assert.match(a.errors[0], /Missing .info/);
  assert.match(a.warnings[0], /Empty/);
  assert.match(b.warnings[1], /Identical/);
  assert.match(c.errors[0], /Missing graph/);
  edit(dir, change(a));
  assert.throws(() => edit(dir, change(b)), /Confirm/);
  edit(dir, { ...change(b), replaceBadInfo: true });
  edit(dir, change(c), graph);
  assert.ok(catalog(dir).every(e => !e.errors.length));
});

test('only new or changed library graphs are offered and symbolic links are never followed', t => {
  const dir = folder(t), library = folder(t);
  edit(dir, create, graph);
  writeFileSync(join(library, 'seed.2.neu'), graph);
  assert.deepEqual(libraryChanges(library, catalog(dir)), []);
  writeFileSync(join(library, 'seed.2.neu'), empty);
  writeFileSync(join(library, 'other.neu'), graph);
  assert.deepEqual(libraryChanges(library, catalog(dir)).sort((a,b) => a.stem.localeCompare(b.stem)),
    [{ stem: 'other', update: false }, { stem: 'seed.2', update: true }]);
  symlinkSync(join(library, 'other.neu'), join(dir, 'link.neu'));
  assert.throws(() => readAsset(dir, 'link.neu'), /regular file/);
  assert.throws(() => readAsset(dir, '../other.neu'), /Unsupported/);
  assert.throws(() => readAsset(dir, '.git/config'), /Unsupported/);
});

test('the local HTTP editor accepts a file upload and rejects cross-origin writes', async t => {
  const dir = folder(t), library = folder(t);
  const server = createEditor(dir, library).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const body = new FormData();
  body.set('change', JSON.stringify(create));
  body.set('graph', new Blob([graph]), 'seed.2.neu');
  const post = headers => fetch(origin + '/api/edit', { method: 'POST', body, headers });
  assert.equal((await post({ origin: 'https://example.com', 'x-neu-editor': '1' })).status, 403);
  assert.equal((await post({ origin })).status, 403);
  assert.deepEqual(readdirSync(dir), []);
  assert.ok((await post({ origin, 'x-neu-editor': '1' })).ok);
  const { entries } = await (await fetch(origin + '/api/catalog')).json();
  assert.deepEqual(entries[0].info, info);
  assert.equal((await fetch(origin + '/.git/config')).status, 404);
  assert.deepEqual(readdirSync(library), []);
});
