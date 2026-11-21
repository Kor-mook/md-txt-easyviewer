'use strict';
function tableCells(line){
 const cells=[];let cell='',code=0,math='';
 const text=line.trim();
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(ch==='\\'&&i+1<text.length){
   const next=text[i+1];
   if(!code&&next==='('&&!math)math='\\)';else if(!code&&next===')'&&math==='\\)')math='';
   cell+=ch+next;i++;continue;
  }
  if(ch==='`'&&!math){let end=i;while(text[end]==='`')end++;const length=end-i;if(!code)code=length;else if(code===length)code=0;cell+=text.slice(i,end);i=end-1;continue;}
  if(ch==='$'&&!code){if(!math)math='$';else if(math==='$')math='';}
  if(ch==='|'&&!code&&!math){cells.push(cell.trim());cell='';}else cell+=ch;
 }
 cells.push(cell.trim());
 if(text.startsWith('|'))cells.shift();
 if(cells[cells.length-1]===''&&text.endsWith('|'))cells.pop();
 return cells;
}
function tableHeader(line,separator){
 if(!line||!separator||!line.includes('|'))return null;
 const heads=tableCells(line),rules=tableCells(separator);
 if(!heads.length||heads.length!==rules.length||!rules.every(x=>/^:?-{3,}:?$/.test(x)))return null;
 return {heads,align:rules.map(x=>x.startsWith(':')&&x.endsWith(':')?'center':x.endsWith(':')?'right':x.startsWith(':')?'left':'')};
}
function displayMathAt(lines,start){
 const line=lines[start].trimStart(),open=line.startsWith('$$')?'$$':line.startsWith('\\[')?'\\[':null;
 if(!open)return null;
 const close=open==='$$'?'$$':'\\]',parts=[];
 for(let i=start;i<lines.length;i++){
  const part=i===start?line.slice(open.length):lines[i],end=part.indexOf(close);
  if(end>=0){if(part.slice(end+close.length).trim())return null;parts.push(part.slice(0,end));return {source:parts.join('\n').trim(),next:i+1};}
  parts.push(part);
 }
 return null;
}
function isPlainText(path){
 return /\.txt$/i.test(path);
}
function renderDocumentContent(path,text){
 return isPlainText(path)?'<pre class="plain-text"><code>'+esc(text)+'</code></pre>':render(text);
}
