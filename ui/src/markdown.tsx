import {createElement,memo,useState,type CSSProperties,type ReactNode} from 'react';
import {CopyText} from './CopyText';
import './markdown.css';

// Provider text is untrusted. Render only text nodes and known elements. Never
// load images, run HTML or turn a non-web destination into a clickable link.
export function inline(text:string):ReactNode[] {
  const out:ReactNode[]=[];
  const tokens=/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\[\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let last=0;
  for(const m of text.matchAll(tokens)){
    const i=m.index!;
    if(i>last)out.push(text.slice(last,i));
    if(m[1])out.push(<code key={i}>{m[1]}</code>);
    else if(m[2])out.push(<strong key={i}>{m[2]}</strong>);
    else if(m[3])out.push(<em key={i}>{m[3]}</em>);
    else out.push(<a key={i} href={m[5]} target="_blank" rel="noopener noreferrer">{m[4]}</a>);
    last=i+m[0].length;
  }
  if(last<text.length)out.push(text.slice(last));
  return out;
}

function Snippet({language,code}:{language:string;code:string}){
  const [wrap,setWrap]=useState(false);
  return <div className="md-snippet" data-wrap={wrap}>
    <div className="md-code-tools">
      <span title={language}>{language||'Code'}</span>
      <button type="button" className="md-wrap" aria-pressed={wrap} onClick={()=>setWrap(v=>!v)}>Wrap</button>
      <CopyText value={code} label="Copy code"/>
    </div>
    <pre className="md-code" tabIndex={0} aria-label={language?language+' code':'Code'}><code>{code}</code></pre>
  </div>;
}

// A pipe in an inline code sample or an escaped pipe belongs to the cell.
function cells(line:string) {
  const parts=[''];
  const tokens=line.trim().match(/\\[\\|]|`[^`]+`|[^\\`|]+|./g)??[];
  for(const token of tokens){
    if(token==='|')parts.push('');
    else parts[parts.length-1]+=token==='\\|'?'|':token;
  }
  if(tokens[0]==='|')parts.shift();
  if(tokens[tokens.length-1]==='|')parts.pop();
  return parts.map(part=>part.trim());
}

function tableAt(lines:string[],start:number){
  const divider=lines[start+1];
  if(!lines[start].includes('|')||!divider?.includes('|')||!/^[\s|:-]+$/.test(divider))return;
  const columns=cells(divider);
  const headings=cells(lines[start]);
  if(!columns.length||columns.length!==headings.length||!columns.every(c=>/^:?-{2,}:?$/.test(c)))return;
  const styles=columns.map((c):CSSProperties=>({
    textAlign:c.endsWith(':')?c.startsWith(':')?'center':'right':'left',
  }));
  const body:string[][]=[];
  let next=start+2;
  while(lines[next]?.includes('|')){
    const row=cells(lines[next]);
    if(row.length!==headings.length)break;
    body.push(row);
    next++;
  }
  return {next,element:<div key={start} className="md-table" tabIndex={0} role="region" aria-label="Table">
    <table>
      <thead><tr>{headings.map((cell,i)=><th key={i} scope="col" style={styles[i]}>{inline(cell)}</th>)}</tr></thead>
      <tbody>{body.map((row,i)=><tr key={i}>
        {row.map((cell,j)=><td key={j} style={styles[j]}>{inline(cell)}</td>)}
      </tr>)}</tbody>
    </table>
  </div>};
}

const bullet=/^(\s*)(?:[-*+]|(\d{1,9})[.)])\s+(.+)$/;
function listAt(lines:string[],start:number,first:RegExpExecArray,depth=0){
  const indent=first[1].length;
  const ordered=!!first[2];
  let next=start;
  const items:ReactNode[]=[];
  while(next<lines.length){
    const item=bullet.exec(lines[next]);
    if(!item||item[1].length!==indent||!!item[2]!==ordered)break;
    const key=next++;
    const content=inline(item[3]);
    while(next<lines.length){
      const child=bullet.exec(lines[next]);
      if(!child||child[1].length<=indent||depth>=6)break;
      const nested=listAt(lines,next,child,depth+1);
      content.push(nested.element);
      next=nested.next;
    }
    items.push(<li key={key}>{content}</li>);
  }
  // A child list can start on the same line number as the character offset of
  // an inline code span. Keep those React keys distinct.
  const key='list-'+start;
  return {next,element:ordered?<ol key={key} start={Number(first[2])}>{items}</ol>:<ul key={key}>{items}</ul>};
}

// Use the line where each block begins as its stable key. In a streaming
// response the user can keep a snippet wrapped and scrolled as more arrives.
export const Markdown=memo(function Markdown({text}:{text:string}){
  const lines=text.split(/\r\n?|\n/);
  const blocks:ReactNode[]=[];
  let paragraph:string[]=[];
  let row=0;
  function flush(){
    if(!paragraph.length)return;
    blocks.push(<p key={row-paragraph.length}>{inline(paragraph.join('\n'))}</p>);
    paragraph=[];
  }
  while(row<lines.length){
    const line=lines[row].trimEnd();
    const fence=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    const heading=/^ {0,3}(#{1,6})\s+(.+)$/.exec(line);
    const quote=/^ {0,3}>/;
    const rule=/^ {0,3}([-*_])(?:[ \t]*\1){2,}$/.test(line);
    const table=tableAt(lines,row);
    const item=bullet.exec(line);
    if(line&&!fence&&!heading&&!quote.test(line)&&!rule&&!table&&!item){
      paragraph.push(line);
      row++;
      continue;
    }
    flush();
    const key=row;
    if(fence){
      const marker=fence[1];
      const info=fence[2].trim();
      row++;
      if(info.endsWith(marker)){
        blocks.push(<Snippet key={key} language="" code={info.slice(0,-marker.length)}/>);
        continue;
      }
      const begin=row;
      while(row<lines.length){
        const end=lines[row].trim();
        if(end.startsWith(marker)&&/^(`+|~+)$/.test(end))break;
        row++;
      }
      const language=info.split(/\s+/,1)[0];
      blocks.push(<Snippet key={key} language={language} code={lines.slice(begin,row).join('\n')}/>);
      if(row<lines.length)row++;
    }else if(table){
      blocks.push(table.element);
      row=table.next;
    }else if(quote.test(line)){
      const quoted:string[]=[];
      while(row<lines.length&&quote.test(lines[row]))quoted.push(lines[row++].replace(/^ {0,3}> ?/,''));
      blocks.push(<blockquote key={key}>{inline(quoted.join('\n'))}</blockquote>);
    }else if(rule){
      blocks.push(<hr key={key}/>);
      row++;
    }else if(heading){
      blocks.push(createElement('h'+Math.min(heading[1].length+1,6),{key},inline(heading[2])));
      row++;
    }else if(item){
      const list=listAt(lines,row,item);
      blocks.push(list.element);
      row=list.next;
    }else row++;
  }
  flush();
  return <div className="md-text">{blocks}</div>;
});
