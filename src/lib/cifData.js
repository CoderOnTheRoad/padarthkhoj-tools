// ─── Full CIF tokenizer / parser ──────────────────────────────────────────────
export function parseCIFFull(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const tokens = [];
  let inBlock = false, blockVal = '';

  for (const line of lines) {
    if (!inBlock && line.startsWith(';')) {
      inBlock = true;
      blockVal = line.slice(1) + '\n';
      continue;
    }
    if (inBlock) {
      if (line.startsWith(';')) {
        inBlock = false;
        tokens.push({ type: 'value', val: blockVal.trim() });
        blockVal = '';
      } else {
        blockVal += line + '\n';
      }
      continue;
    }
    const commentIdx = line.indexOf('#');
    const stripped = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
    const re = /'[^']*'|"[^"]*"|\S+/g;
    let m;
    while ((m = re.exec(stripped)) !== null) {
      const raw = m[0];
      if (raw.toLowerCase() === 'loop_') {
        tokens.push({ type: 'loop' });
      } else if (raw.startsWith('_')) {
        tokens.push({ type: 'key', val: raw.toLowerCase() });
      } else if (raw.startsWith("'") || raw.startsWith('"')) {
        tokens.push({ type: 'value', val: raw.slice(1, -1) });
      } else if (raw === '.' || raw === '?') {
        tokens.push({ type: 'value', val: null });
      } else {
        tokens.push({ type: 'value', val: raw });
      }
    }
  }

  const data = {};
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.type === 'key') {
      i++;
      if (i < tokens.length && tokens[i].type === 'value') {
        data[tok.val] = tokens[i].val;
        i++;
      }
    } else if (tok.type === 'loop') {
      i++;
      const keys = [];
      while (i < tokens.length && tokens[i].type === 'key') {
        keys.push(tokens[i].val);
        i++;
      }
      const rows = [];
      while (i < tokens.length && tokens[i].type === 'value') {
        const row = {};
        for (let k = 0; k < keys.length; k++) {
          row[keys[k]] = tokens[i] ? tokens[i].val : null;
          i++;
        }
        rows.push(row);
      }
      keys.forEach(k => { data[k] = rows.map(r => r[k]); });
      data['__loops__'] = data['__loops__'] || [];
      data['__loops__'].push({ keys, rows });
    } else {
      i++;
    }
  }
  return data;
}

