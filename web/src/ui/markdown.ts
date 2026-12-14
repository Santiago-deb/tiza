// Markdown chico y seguro para el chat del asistente: arma nodos del DOM (nunca innerHTML con texto ajeno).
// Soporta títulos, párrafos, listas (viñetas, numeradas y de tareas), citas, bloques de código, separadores,
// tablas simples y, dentro de la línea, **negrita**, *cursiva*, `código`, ~~tachado~~ y [enlaces](https://…).

function inline(text: string, into: HTMLElement) {
  // orden de prioridad: código, enlace, negrita, tachado, cursiva
  const re = /(`[^`]+`)|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(\*\*|__)(.+?)\4|~~(.+?)~~|(\*|_)(?=\S)(.+?)(?<=\S)\7/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) into.append(text.slice(last, m.index));
    if (m[1]) into.append(Object.assign(document.createElement('code'), { textContent: m[1].slice(1, -1) }));
    else if (m[2]) {
      const a = document.createElement('a');
      a.href = m[3];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      inline(m[2], a);
      into.append(a);
    } else if (m[5]) { const b = document.createElement('strong'); inline(m[5], b); into.append(b); }
    else if (m[6]) { const s = document.createElement('s'); inline(m[6], s); into.append(s); }
    else if (m[8]) { const i = document.createElement('em'); inline(m[8], i); into.append(i); }
    last = m.index! + m[0].length;
  }
  if (last < text.length) into.append(text.slice(last));
}

export function renderMarkdown(src: string): DocumentFragment {
  const out = document.createDocumentFragment();
  const lines = src.replace(/\r/g, '').split('\n');
  let i = 0;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K) => document.createElement(tag);

  while (i < lines.length) {
    const line = lines[i];
    // bloque de código
    if (/^```/.test(line)) {
      const pre = el('pre');
      const code = el('code');
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      code.textContent = body.join('\n');
      pre.append(code);
      out.append(pre);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    // título
    const hm = /^(#{1,4})\s+(.*)$/.exec(line);
    if (hm) {
      const hh = el(hm[1].length <= 2 ? 'h3' : 'h4');
      inline(hm[2], hh);
      out.append(hh);
      i++;
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) { out.append(el('hr')); i++; continue; }
    // cita
    if (/^>\s?/.test(line)) {
      const q = el('blockquote');
      const body: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) body.push(lines[i++].replace(/^>\s?/, ''));
      q.append(renderMarkdown(body.join('\n')));
      out.append(q);
      continue;
    }
    // tabla
    if (/^\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const table = el('table');
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = el('tr');
      for (const c of cells(line)) { const th = el('th'); inline(c, th); head.append(th); }
      table.append(head);
      i += 2;
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) {
        const tr = el('tr');
        for (const c of cells(lines[i++])) { const td = el('td'); inline(c, td); tr.append(td); }
        table.append(tr);
      }
      out.append(table);
      continue;
    }
    // listas
    const lm = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (lm) {
      const ordered = /\d/.test(lm[2]);
      const list = el(ordered ? 'ol' : 'ul');
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (!m || /\d/.test(m[2]) !== ordered) break;
        const li = el('li');
        let text = m[3];
        const task = /^\[( |x|X)\]\s+(.*)$/.exec(text);
        if (task) { li.className = 'task' + (task[1] !== ' ' ? ' done' : ''); text = task[2]; }
        if (m[1].length >= 2) li.classList.add('sub');
        inline(text, li);
        list.append(li);
        i++;
        // continuación de la misma viñeta
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i])) { li.append(' '); inline(lines[i++].trim(), li); }
      }
      out.append(list);
      continue;
    }
    // párrafo
    const p = el('p');
    const body: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|>\s?|\s*([-*+]|\d+[.)])\s+|\|)/.test(lines[i])) body.push(lines[i++]);
    if (!body.length) body.push(lines[i++]);
    body.forEach((b, k) => { if (k) p.append(el('br')); inline(b, p); });
    out.append(p);
  }
  return out;
}
