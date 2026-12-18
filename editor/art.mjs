const paths = {
  nodes: 'M2 4h7v6H2z M15 14h7v6h-7z M9 7h1c5 0-1 10 5 10 M5 7h1m12 10h1',
  folder: 'M2 7V4h7l3 3h10v13H2z M2 10h20',
  star: 'M12 2l3 6.5 7 .9-5.1 4.9 1.3 7L12 18l-6.2 3.3 1.3-7L2 9.4l7-.9z',
  refresh: 'M20 4v5h-5 M4 20v-5h5 M20 9A8.5 8.5 0 0 0 5 7 M4 15a8.5 8.5 0 0 0 15 2',
  plus: 'M12 5v14M5 12h14',
  close: 'M5 5l14 14M5 19L19 5',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0 M16 16l5 5',
  save: 'M4 3h12l5 5v13H3V3z M7 3v6h9V3 M7 21v-7h10v7',
  back: 'M10 5l-7 7 7 7M3 12h18',
  image: 'M3 3h18v18H3zM3 17l5-5 3 3 5-6 5 6M10 8a1.5 1.5 0 1 0-3 0 1.5 1.5 0 0 0 3 0',
  download: 'M12 3v12M7 10l5 5 5-5M4 15v5h16v-5',
  replace: 'M3 7h17l-4-4M21 17H4l4 4',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1.5 15h11L19 6M10 10v7M14 10v7',
  warning: 'M12 3 2 21h20z M12 10v4m0 3v.1',
  tool: 'M20.5 6a6 6 0 0 1-7.7 7.7l-6.7 6.7a2 2 0 0 1-3-3l6.7-6.7a6 6 0 0 1 7.7-7.6L14 6.6l3.1 3z',
  math: 'M3 7h7M6.5 3.5v7M14 7h7M4 14l5 5M9 14l-5 5M14 15h7M14 19h7',
  logic: 'M5 3v10a5 5 0 0 0 5 5h10l-3 3M20 18l-3-3M5 11h5a5 5 0 0 0 5-5V3M12 6l3-3 3 3',
  chat: 'M3 4h18v13H9l-6 4z M7 9h10M7 13h6',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<path d="${paths[name]}"/>`;
  return svg;
}

// Miniature of the actual layout. Only numeric coordinates and fixed colors
// enter the SVG, never text or code from a downloaded graph.
export function graphArt(nodes) {
  const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const dx = Math.max(...xs) - left, dy = Math.max(...ys) - top;
  const scale = Math.max(.48, Math.min(1.7, 3.5 / Math.sqrt(nodes.length)));
  const w = 35 * scale, h = 23 * scale;
  const spots = new Map();
  const colors = ['#fa699e', '#8da6ff', '#41d3ce', '#ba97ff', '#ffc174'];
  nodes.forEach((node, index) => {
    const x = dx ? 40 + (node.x - left) / dx * 280 : 180;
    const y = dy ? 32 + (node.y - top) / dy * 136 : 100;
    spots.set(node.id, { x, y, color: colors[index % colors.length] });
  });
  const links = [], blocks = [];
  for (const node of nodes) {
    const { x, y, color } = spots.get(node.id);
    for (const source of node.sources) {
      const prev = spots.get(source);
      if (!prev) continue;
      const start = prev.x + w / 2, end = x - w / 2;
      const bend = Math.max(14, (end - start) * .55);
      links.push(`<path d="M${start} ${prev.y} C${start + bend} ${prev.y} ${end - bend} ${y} ${end} ${y}" stroke="${prev.color}"/>`);
    }
    blocks.push(`<g transform="translate(${x - w / 2} ${y - h / 2}) scale(${scale})">
      <rect width="35" height="23" rx="3" fill="#383a54" stroke="#71748e" stroke-width=".7"/>
      <path d="M3 0h29q3 0 3 3v2H0V3Q0 0 3 0" fill="${color}"/>
      <path d="M7 11h13M7 16h20" stroke="#777c9a" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="0" cy="11.5" r="2" fill="#d6ddfb"/>
      <circle cx="35" cy="11.5" r="2" fill="${color}"/>
    </g>`);
  }
  return `<svg viewBox="0 0 360 200" role="img" aria-label="Graph layout"><g fill="none" stroke-width="1.6">${links.join('')}</g>${blocks.join('')}</svg>`;
}
