import { createElement } from 'react';

const BT = String.fromCharCode(96);
const FENCE = BT + BT + BT;

export function inline(text: string) {
  const out: any[] = [];
  const re = new RegExp(
    '(' + BT + '[^' + BT + ']+' + BT + ')|(\\*\\*[^*]+\\*\\*)|(\\*[^*]+\\*)|(\\[[^\\]]+\\]\\(https?://[^)]+\\))',
    'g'
  );
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith(BT)) {
      out.push(<code key={k++}>{tok.slice(1, -1)}</code>);
    } else if (tok.startsWith('**')) {
      out.push(<strong key={k++}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('*')) {
      out.push(<em key={k++}>{tok.slice(1, -1)}</em>);
    } else {
      const mm = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(tok);
      if (mm) {
        out.push(
          <a key={k++} href={mm[2]} target="_blank" rel="noreferrer">
            {mm[1]}
          </a>
        );
      } else {
        out.push(tok);
      }
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderLines(src: string) {
  const nodes: any[] = [];
  let para: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushPara = () => {
    if (para.length) {
      nodes.push(<p key={'p' + nodes.length}>{inline(para.join('\n'))}</p>);
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      const L = list;
      const items = L.items.map((t, i) => <li key={i}>{inline(t)}</li>);
      nodes.push(
        L.ordered ? (
          <ol key={'l' + nodes.length}>{items}</ol>
        ) : (
          <ul key={'l' + nodes.length}>{items}</ul>
        )
      );
      list = null;
    }
  };

  const lines=src.split('\n');
  const cells=(s:string)=>s.trim().replace(/^\||\|$/g,'').split('|').map(c=>c.trim());
  for (let row=0;row<lines.length;row++) {
    const raw=lines[row];
    if(raw.includes('|')&&lines[row+1]?.includes('|')&&cells(lines[row+1]).every(c=>/^:?-{2,}:?$/.test(c))){
      flushPara();flushList();
      const header=cells(raw);
      const body:string[][]=[];
      row++;
      while(lines[row+1]?.includes('|')&&cells(lines[row+1]).length===header.length)body.push(cells(lines[++row]));
      nodes.push(<div key={'table'+row} className="md-table"><table><thead><tr>
        {header.map((c,i)=><th key={i}>{inline(c)}</th>)}
      </tr></thead><tbody>
        {body.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{inline(c)}</td>)}</tr>)}
      </tbody></table></div>);
      continue;
    }
    const t = raw.replace(/\s+$/, '');
    if (!t.trim()) {
      flushPara();
      flushList();
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) {
      flushPara();
      flushList();
      nodes.push(
        createElement('h' + Math.min(h[1].length + 1, 4), { key: 'h' + nodes.length }, inline(h[2]))
      );
      continue;
    }
    const b = /^\s*[-*+]\s+(.*)$/.exec(t);
    if (b) {
      flushPara();
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      list.items.push(b[1]);
      continue;
    }
    const o = /^\s*\d+[.)]\s+(.*)$/.exec(t);
    if (o) {
      flushPara();
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push(o[1]);
      continue;
    }
    const q = /^>\s?(.*)$/.exec(t);
    if (q) {
      flushPara();
      flushList();
      nodes.push(
        <blockquote key={'q' + nodes.length}>{inline(q[1])}</blockquote>
      );
      continue;
    }
    flushList();
    para.push(t);
  }
  flushPara();
  flushList();
  return nodes;
}

export function Markdown({ text }: { text: string }) {
  const blocks: { code: string | null; text: string }[] = [];
  const parts = text.split(FENCE);
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) {
      const body = parts[i].replace(/^[a-zA-Z0-9_-]+\n/, '').replace(/\n$/, '');
      blocks.push({ code: body, text: '' });
    } else if (parts[i].length) {
      blocks.push({ code: null, text: parts[i] });
    }
  }
  return (
    <>
      {blocks.map((b, i) =>
        b.code !== null ? (
          <pre className="md-code" key={i}>
            <code>{b.code}</code>
          </pre>
        ) : (
          <div className="md-text" key={i}>
            {renderLines(b.text)}
          </div>
        )
      )}
    </>
  );
}
