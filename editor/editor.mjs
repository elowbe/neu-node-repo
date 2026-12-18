import { draft, inspectGraph } from './graph.mjs';
import { graphArt, icon } from './art.mjs';

const $ = id => document.getElementById(id);
const form = $('listing');
const field = name => form.elements.namedItem(name);
const fields = ['name', 'short-description', 'author', 'category', 'version', 'markdown-readme'];
const hasIssues = entry => entry.errors.length || entry.warnings.length;
const title = entry => entry.info?.name || entry.stem;
const byStem = stem => entries.find(entry => entry.stem === stem);
const desktop = matchMedia('(min-width: 721px)');
let entries = [], current, group = 'all', dirty = false, busy = false;
let graph, graphFile, imageFile, imageUrl, clearPreview, replacing;
let noticeTimer;

document.querySelectorAll('[data-icon]').forEach(el => el.append(icon(el.dataset.icon)));
if (!/Mac/.test(navigator.platform)) $('shortcut').textContent = 'Ctrl K';

function element(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text ?? '';
  if (className) el.className = className;
  return el;
}

function notify(message, error = false) {
  const box = $('notice');
  box.textContent = message;
  box.classList.toggle('error', error);
  box.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => box.hidden = true, error ? 8000 : 3000);
}

async function request(path, body) {
  const response = await fetch(path, body && { method: 'POST', body, headers: { 'X-Neu-Editor': '1' } });
  if (!response.ok) throw new Error((await response.json()).error);
  return response;
}

async function perform(action) {
  if (busy) return;
  busy = true;
  document.querySelector('.workspace').inert = true;
  try {
    await action();
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy = false;
    document.querySelector('.workspace').inert = false;
  }
}

function assetUrl(entry) {
  return '/files/' + entry.stem + '.' + entry.preview + '?v=' + entry.revision;
}

function thumbnail(entry) {
  if (entry.preview && entry.revision) {
    const img = element('img', '', 'thumb');
    img.src = assetUrl(entry);
    img.loading = 'lazy';
    img.alt = '';
    return img;
  }
  const kind = { MATH: 'math', TOOL: 'tool', LLM: 'chat', LOGIC: 'logic', FILE: 'folder', IMAGE: 'image' };
  const name = kind[entry.info?.category.toUpperCase()] ?? 'nodes';
  const el = element('span', '', 'thumb ' + name);
  el.append(icon(name));
  return el;
}

function renderList() {
  const query = $('search').value.trim().toLowerCase();
  const category = $('filter').value;
  const list = $('list');
  list.replaceChildren();
  for (const entry of entries) {
    const info = entry.info;
    if (group === 'featured' && !info?.featured) continue;
    if (group === 'review' && !hasIssues(entry)) continue;
    if (category && info?.category.toUpperCase() !== category) continue;
    const search = [entry.stem + '.neu', title(entry), info?.category, info?.author,
      info?.['short-description'], info?.dependencies.join(' ')].join(' ');
    if (!search.toLowerCase().includes(query)) continue;
    const row = element('button', '', 'row');
    row.setAttribute('aria-current', String(current === entry));
    const labels = element('span');
    labels.append(element('strong', title(entry)), element('small', entry.stem + '.neu'));
    row.append(thumbnail(entry), labels);
    if (hasIssues(entry) || info?.featured) {
      const flag = element('span', '', hasIssues(entry) ? 'warning' : 'star');
      flag.append(icon(hasIssues(entry) ? 'warning' : 'star'));
      flag.title = [...entry.errors, ...entry.warnings].join(' ') || 'Featured';
      row.append(flag);
    }
    row.onclick = () => {
      if (entry !== current && !mayDiscard()) return;
      if (entry !== current) select(entry);
      document.body.classList.add('editing');
    };
    list.append(row);
  }
  if (!list.childElementCount) list.append(element('p', entries.length ? 'No matching nodes.' : 'No nodes yet.'));
}

function filterBy(value) {
  group = value;
  document.querySelectorAll('[data-filter]').forEach(button => {
    button.setAttribute('aria-pressed', String(group === button.dataset.filter));
  });
  renderList();
}

async function refresh(stem, reset = false) {
  const catalog = await (await request('/api/catalog')).json();
  $('repo').textContent = catalog.name;
  entries = catalog.entries.sort((a, b) => title(a).localeCompare(title(b), 'en', { sensitivity: 'base', numeric: true }));
  $('count').textContent = entries.length;
  $('issues').textContent = entries.filter(hasIssues).length;
  const categories = [...new Set(entries.map(e => e.info?.category.toUpperCase()).filter(Boolean))].sort();
  const previous = $('filter').value;
  $('filter').replaceChildren(new Option('All categories', ''), ...categories.map(c => new Option(c, c)));
  $('categories').replaceChildren(...categories.map(c => new Option(c, c)));
  if (reset) {
    $('search').value = '';
    filterBy('all');
  } else if (categories.includes(previous)) $('filter').value = previous;
  select(byStem(stem) ?? entries[0]);
  $('list').querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
}

function mayDiscard() {
  return !dirty || confirm('Discard unsaved changes to this listing?');
}

function select(entry) {
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = imageFile = graphFile = null;
  clearPreview = dirty = false;
  current = entry;
  renderList();
  form.hidden = !entry;
  $('empty').hidden = Boolean(entry);
  if (!entry) return;
  graph = entry.graph;
  const info = entry.info;
  form.querySelectorAll('input, textarea, button').forEach(control => control.disabled = !info);
  field('stem').value = entry.stem;
  for (const key of fields) field(key).value = info?.[key] ?? '';
  field('dependencies').value = info?.dependencies.join(', ') ?? '';
  $('featured').setAttribute('aria-pressed', String(info?.featured ?? false));
  $('title').textContent = entry.revision ? title(entry) : 'Import node';
  $('delete').hidden = !entry.revision;
  $('ports').open = false;
  $('warnings').replaceChildren(...[...entry.errors, ...entry.warnings].map(text => element('p', text)));
  $('warnings').hidden = !hasIssues(entry);
  renderFiles();
  updateForm();
  document.querySelector('main').scrollTop = 0;
}

function metadata() {
  const info = { ...current.info };
  for (const key of fields) info[key] = field(key).value;
  info.dependencies = field('dependencies').value.split(',').map(d => d.trim()).filter(Boolean);
  info.featured = $('featured').getAttribute('aria-pressed') === 'true';
  return info;
}

function updateForm() {
  const info = metadata();
  const stem = field('stem').value;
  const changed = stem !== current.stem || JSON.stringify(info) !== JSON.stringify(current.info);
  dirty = Boolean(current.info && (!current.revision || changed || graphFile || imageFile || clearPreview));
  $('save').disabled = !dirty && !(current.info && current.errors.length);
  $('revert').disabled = !dirty;
  $('revert').textContent = current.revision ? 'Revert' : 'Cancel';
  $('preview-name').textContent = info.name || stem;
  $('preview-description').textContent = info['short-description'];
  $('preview-category').textContent = info.category || 'Uncategorized';
  $('preview-star').hidden = !info.featured;
  $('byline').textContent = [info.author && 'by ' + info.author, info.version && 'v' + info.version].filter(Boolean).join(' · ');
  $('destination').textContent = info.category.trim().toUpperCase() === 'TOOL'
    ? 'Neu adds this to the Tools menu.' : 'Neu installs this module in projects/lib.';
  $('graph-name').textContent = stem + '.neu';
}

function renderFiles() {
  const src = imageUrl || (!clearPreview && current.preview && current.revision && assetUrl(current));
  const art = $('art');
  art.replaceChildren();
  art.removeAttribute('title');
  if (src) {
    const img = element('img');
    img.alt = 'Listing image';
    img.src = src;
    art.append(img);
  } else if (graph?.nodes.length) {
    art.innerHTML = graphArt(graph.nodes);
    art.append(element('small', 'Graph view'));
    art.title = 'This diagram is only visible in the editor. Add an image to show a preview in Neu.';
  } else {
    art.append(element('span', graph ? 'Empty graph' : 'No graph'));
  }
  $('choose-image').querySelector('span').textContent = src ? 'Change image' : 'Add image';
  $('clear-image').hidden = !src;
  $('download').hidden = !current.exts.includes('neu') || !current.revision;
  $('download').href = '/files/' + current.stem + '.neu';
  $('download').download = current.stem + '.neu';
  const size = graphFile?.size ?? current.size;
  $('graph-stats').textContent = !graph ? 'Choose a valid graph' :
    `${graph.nodes.length} ${graph.nodes.length === 1 ? 'node' : 'nodes'} · ${(size / 1024).toLocaleString('en', { maximumFractionDigits: 1 })} KB`;
  $('paths').hidden = !graph?.localPaths;
  const ports = $('ports');
  ports.hidden = !graph || !(graph.inputs.length + graph.outputs.length);
  if (!ports.hidden) {
    ports.querySelector('summary').textContent = `Inputs (${graph.inputs.length}) and outputs (${graph.outputs.length})`;
    const details = ports.querySelector('div');
    details.replaceChildren();
    for (const key of ['inputs', 'outputs']) {
      if (graph[key].length) details.append(element('strong', key === 'inputs' ? 'Inputs' : 'Outputs'), element('p', graph[key].join(', ')));
    }
  }
}

async function chooseGraph(file, replace) {
  if (!file?.name.toLowerCase().endsWith('.neu')) throw new Error('Choose a .neu file.');
  const next = inspectGraph(await file.text());
  if (!replace) {
    const stem = file.name.slice(0, -4).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[._-]+/, '') || 'new-node';
    const match = entries.find(entry => entry.stem.toLowerCase() === stem.toLowerCase());
    if (match && !match.revision) throw new Error('Resolve the file issue in the repository first.');
    if (!mayDiscard()) return;
    select(match ?? {
      stem, exts: [], info: draft(stem, next), graph: next, warnings: [], errors: []
    });
  }
  graphFile = file;
  graph = next;
  document.body.classList.add('editing');
  const message = current.exts.includes('neu') ? `Saving replaces the graph in ${current.stem}.neu. The original in your library stays unchanged.` : '';
  const empty = !graph.nodes.length ? 'This graph is empty.' : '';
  $('warnings').textContent = [message, empty].filter(Boolean).join(' ');
  $('warnings').hidden = !message && !empty;
  renderFiles();
  updateForm();
}

async function openImporter() {
  const dialog = $('importer');
  const library = $('library');
  library.textContent = 'Looking for new or changed graphs…';
  dialog.showModal();
  try {
    const changes = await (await request('/api/library')).json();
    if (!changes) library.textContent = 'No library found. Choose a .neu file above.';
    else if (!changes.length) library.textContent = 'All library graphs are up to date.';
    else {
      library.replaceChildren();
      for (const { stem, update } of changes) {
        const button = element('button', stem + '.neu');
        button.append(element('small', update ? 'Updated' : 'New'));
        button.onclick = () => {
          dialog.close();
          perform(async () => {
            const name = stem + '.neu';
            const data = await (await request('/library/' + name)).blob();
            await chooseGraph(new File([data], name), false);
          });
        };
        library.append(button);
      }
    }
  } catch (error) {
    library.textContent = error.message;
  }
}

async function submit(action) {
  const original = current.revision ? current.stem : null;
  const stem = action === 'delete' ? original : field('stem').value;
  if (action === 'delete') {
    const names = current.exts.map(ext => stem + '.' + ext);
    if (!confirm(`Delete these files from the repository?\n\n${names.join('\n')}\n\nYour Neu library will stay unchanged.`)) return;
  } else {
    if (current.badInfo && !confirm(`Overwrite the invalid ${original}.info with this listing?`)) return;
    if (original && stem !== original && !confirm(`Rename ${original}.neu and its associated files to ${stem}?`)) return;
  }

  const data = new FormData();
  data.set('change', JSON.stringify({
    action, original, stem, info: metadata(), revision: current.revision, clearPreview, replaceBadInfo: current.badInfo
  }));
  if (action === 'save') {
    if (graphFile) data.set('graph', graphFile);
    if (imageFile) data.set('image', imageFile);
  }
  await request('/api/edit', data);
  dirty = false;
  await refresh(stem, !original || original !== stem);
  notify(action === 'delete' ? `Deleted ${stem}` : `Saved ${stem}`);
}

$('search').oninput = $('filter').onchange = renderList;
document.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => filterBy(b.dataset.filter));
$('back').onclick = () => document.body.classList.remove('editing');
$('refresh').onclick = () => {
  if (mayDiscard()) perform(async () => {
    await refresh(current?.stem);
    notify('Refreshed from disk');
  });
};
$('featured').onclick = () => {
  $('featured').setAttribute('aria-pressed', String(!metadata().featured));
  updateForm();
};
form.oninput = updateForm;
form.onsubmit = event => {
  event.preventDefault();
  if (!$('save').disabled) perform(() => submit('save'));
};
$('revert').onclick = () => {
  if (mayDiscard()) select(current.revision ? current : entries[0]);
};
$('delete').onclick = () => perform(() => submit('delete'));
$('import').onclick = $('first').onclick = openImporter;
$('cancel').onclick = () => $('importer').close();
$('browse').onclick = $('replace').onclick = event => {
  replacing = event.currentTarget === $('replace');
  $('importer').close();
  $('graph-file').click();
};
$('graph-file').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) perform(() => chooseGraph(file, replacing));
};
$('choose-image').onclick = () => $('image-file').click();
$('image-file').onchange = event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (!/^image\/(gif|png|jpeg)$/.test(file.type)) return notify('Choose a PNG, GIF or JPEG image.', true);
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageFile = file;
  imageUrl = URL.createObjectURL(file);
  clearPreview = false;
  renderFiles();
  updateForm();
};
$('clear-image').onclick = () => {
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = imageFile = null;
  clearPreview = Boolean(current.preview);
  renderFiles();
  updateForm();
};

window.addEventListener('beforeunload', event => {
  if (dirty) {
    event.preventDefault();
    event.returnValue = true;
  }
});
window.addEventListener('keydown', event => {
  if (!(event.metaKey || event.ctrlKey) || $('importer').open || busy) return;
  if (event.key.toLowerCase() === 's') {
    event.preventDefault();
    if (current && !$('save').disabled) form.requestSubmit();
  }
  if (event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (!desktop.matches) document.body.classList.remove('editing');
    $('search').focus();
    $('search').select();
  }
});
perform(() => refresh());
