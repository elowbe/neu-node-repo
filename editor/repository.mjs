import { createHash } from 'node:crypto';
import {
  existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, unlinkSync, writeFileSync
} from 'node:fs';
import { basename, join } from 'node:path';
import { draft, inspectGraph } from './graph.mjs';

const previews = ['png', 'gif', 'jpg', 'jpeg']; // Match CommunityCenterDisplay's order.
const extensions = ['neu', 'info', ...previews, 'mp4'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const validStem = stem => typeof stem === 'string' && /^[a-z0-9][a-z0-9._-]*$/i.test(stem);

function groups(dir) {
  const entries = new Map();
  for (const name of readdirSync(dir).sort()) {
    const dot = name.lastIndexOf('.');
    const stem = name.slice(0, dot), ext = name.slice(dot + 1);
    if (dot < 1 || !extensions.includes(ext)) continue;
    if (!entries.has(stem)) entries.set(stem, []);
    entries.get(stem).push(ext);
  }
  return entries;
}

function statFile(file) {
  const stat = lstatSync(file, { bigint: true });
  if (!stat.isFile()) throw new Error(`${basename(file)} must be a regular file.`);
  return stat;
}

export function readAsset(dir, name) {
  const dot = name.lastIndexOf('.');
  if (dot < 1 || !validStem(name.slice(0, dot)) || !['neu', ...previews].includes(name.slice(dot + 1))) {
    throw new Error('Unsupported file name.');
  }
  const file = join(dir, name);
  statFile(file);
  return readFileSync(file);
}

function revision(dir, stem, exts) {
  const stamps = exts.map(ext => {
    const { ino, size, ctimeNs } = statFile(join(dir, stem + '.' + ext));
    return `${ext}:${ino}:${size}:${ctimeNs}`;
  });
  return hash(stem + ':' + stamps.join(','));
}

function validateInfo(info) {
  for (const key of ['name', 'short-description', 'category', 'author', 'version', 'markdown-readme']) {
    if (typeof info?.[key] !== 'string') throw new Error(`Expected text in “${key}”.`);
  }
  if (!info.name.trim() || !info.category.trim()) throw new Error('Enter a name and a category.');
  if (typeof info.featured !== 'boolean') throw new Error('Featured must be true or false.');
  if (!Array.isArray(info.dependencies) || info.dependencies.some(d => typeof d !== 'string')) {
    throw new Error('Dependencies must be a list of names.');
  }
  return info;
}

function readEntry(dir, stem, exts) {
  const errors = [], warnings = [];
  const entry = { stem, exts, errors, warnings, preview: previews.find(ext => exts.includes(ext)) };
  try {
    if (!validStem(stem)) throw new Error('Rename the files using letters, numbers, dots, hyphens or underscores.');
    entry.revision = revision(dir, stem, exts);
  } catch (error) {
    errors.push(error.message);
    return entry;
  }
  if (!exts.includes('neu')) {
    errors.push('Missing graph. Choose a .neu file to complete the pair.');
  } else {
    const bytes = readAsset(dir, stem + '.neu');
    entry.hash = hash(bytes);
    entry.size = bytes.length;
    try {
      entry.graph = inspectGraph(bytes.toString());
      if (!entry.graph.nodes.length) warnings.push('Empty graph. Running it has no effect.');
    } catch (error) {
      errors.push(error.message);
    }
  }
  if (!exts.includes('info')) {
    errors.push('Missing .info file. Complete the listing and save it.');
  } else {
    try {
      const text = readFileSync(join(dir, stem + '.info'), 'utf8').replace(/^\uFEFF/, '');
      entry.info = validateInfo(JSON.parse(text));
    } catch (error) {
      entry.badInfo = true;
      errors.push('Invalid .info file. ' + error.message);
    }
  }
  entry.info ??= draft(stem, entry.graph ?? { nodes: [], inputs: [], outputs: [] });
  return entry;
}

export function catalog(dir) {
  const entries = [], seen = new Map();
  for (const [stem, exts] of [...groups(dir)].sort(([a], [b]) => a.localeCompare(b))) {
    if (!exts.includes('neu') && !exts.includes('info')) continue;
    const entry = readEntry(dir, stem, exts);
    if (entry.hash) {
      if (seen.has(entry.hash)) entry.warnings.push(`Identical graph to ${seen.get(entry.hash)}.neu.`);
      else seen.set(entry.hash, stem);
    }
    entries.push(entry);
  }
  return entries;
}

export function libraryChanges(library, entries) {
  const local = new Map(entries.map(entry => [entry.stem, entry.hash]));
  const changes = [];
  if (!existsSync(library)) return null;
  for (const file of readdirSync(library, { withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith('.neu')) continue;
    const stem = file.name.slice(0, -4);
    if (!validStem(stem)) continue;
    const bytes = readAsset(library, file.name);
    if (local.get(stem) !== hash(bytes)) changes.push({ stem, update: local.has(stem) });
  }
  return changes;
}

function imageExtension(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (/^GIF8[79]a$/.test(bytes.subarray(0, 6).toString())) return 'gif';
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'jpg';
  throw new Error('Choose a PNG, GIF or JPEG preview.');
}

// Stage all writes before touching the originals. Exclusive links prevent a rename
// from overwriting another listing, even if a file appeared after validation.
function applyChanges(dir, remove, writes) {
  const temp = mkdtempSync(join(dir, '.neu-edit-'));
  const backup = join(temp, 'originals');
  const saved = [], installed = [];
  try {
    mkdirSync(backup);
    for (const [name, bytes] of writes) writeFileSync(join(temp, name), bytes, { flag: 'wx' });
    for (const name of remove) {
      renameSync(join(dir, name), join(backup, name));
      saved.push(name);
    }
    for (const [name] of writes) {
      linkSync(join(temp, name), join(dir, name));
      installed.push(name);
    }
  } catch (error) {
    for (const name of installed) unlinkSync(join(dir, name));
    for (const name of saved) linkSync(join(backup, name), join(dir, name));
    rmSync(temp, { recursive: true });
    throw error;
  }
  rmSync(temp, { recursive: true });
}

export function edit(dir, change, graph, image) {
  const { original, stem, action } = change;
  if (!['save', 'delete'].includes(action) || !validStem(stem) || (original !== null && !validStem(original))) {
    throw new Error('Use a file name starting with a letter or number, followed by letters, numbers, dots, underscores or hyphens.');
  }
  const files = groups(dir);
  const exts = files.get(original) ?? [];
  if (original !== null && (!exts.length || revision(dir, original, exts) !== change.revision)) {
    throw new Error('These files changed on disk. Refresh before editing again.');
  }
  if (action === 'delete') {
    if (original === null || original !== stem) throw new Error('Select a saved node to delete.');
    return applyChanges(dir, exts.map(ext => original + '.' + ext), []);
  }

  const conflict = [...files.keys()].find(name => name !== original && name.toLowerCase() === stem.toLowerCase());
  if (conflict) throw new Error(`Files for “${conflict}” already exist. Choose another file name.`);
  const old = original && readEntry(dir, original, exts);
  if (old?.badInfo && !change.replaceBadInfo) throw new Error('Confirm replacement of the invalid .info file.');
  if (graph) inspectGraph(graph.toString());
  else if (!old?.graph) throw new Error('Choose a valid .neu graph before saving.');

  const info = validateInfo(change.info);
  const updates = new Map([['info', JSON.stringify(info, null, 2) + '\n']]);
  if (graph) updates.set('neu', graph);
  if (image) updates.set(imageExtension(image), image);

  const remove = [];
  for (const ext of exts) {
    const drop = (image || change.clearPreview) && previews.includes(ext);
    if (original === stem && !drop && !updates.has(ext)) continue;
    const name = original + '.' + ext;
    remove.push(name);
    if (!drop && !updates.has(ext)) updates.set(ext, readFileSync(join(dir, name)));
  }
  applyChanges(dir, remove, [...updates].map(([ext, bytes]) => [stem + '.' + ext, bytes]));
}
