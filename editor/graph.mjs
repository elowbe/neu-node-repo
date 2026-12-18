// The repository and the browser inspect the same format. Never execute node code.
export function inspectGraph(text) {
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Choose a .neu file containing valid JSON.');
  }
  if (!Array.isArray(data?.nodes) || data.nodes.some(n => typeof n?.class !== 'string')) {
    throw new Error('Expected a Neu graph with a nodes array and a class for each node.');
  }

  const inputs = [], outputs = [];
  const nodes = data.nodes.map(node => {
    const kind = node.class.split('.').at(-1);
    const props = node.properties ?? {};
    if (kind === 'ModuleInputNode') inputs.push(props.label);
    if (kind === 'ModuleOutputNode') outputs.push(props.label);
    const sources = (node.attributes ?? []).map(a => a.connected?.nodeID).filter(Boolean);
    return {
      id: node.id, kind, x: Number(props.x) || 0, y: Number(props.y) || 0,
      sources: [...new Set(sources)]
    };
  });
  return { nodes, inputs, outputs, localPaths: /\/Users\/|\/home\/|[A-Z]:\\+Users\\+/i.test(text) };
}

export function draft(stem, graph) {
  const name = stem.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, c => c.toUpperCase());
  const modules = graph.inputs.length + graph.outputs.length;
  const has = pattern => graph.nodes.some(n => pattern.test(n.kind));
  const dependencies = [];
  if (has(/ComfyUI/)) dependencies.push('comfyui');
  if (has(/Ollama/)) dependencies.push('ollama');
  const section = (heading, labels) => labels.length
    ? ['## ' + heading, ...labels.map(label => '- `' + label + '`')].join('\n') : '';
  const readme = [section('Inputs', graph.inputs), section('Outputs', graph.outputs)].filter(Boolean).join('\n\n');
  return {
    name, 'short-description': '', category: !modules && has(/^UiWindow/) ? 'TOOL' : 'UTILITY',
    version: '1', author: '', featured: false, 'markdown-readme': readme, dependencies
  };
}
