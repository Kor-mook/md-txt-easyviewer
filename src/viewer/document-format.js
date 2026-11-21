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

// Clipboard HTML and persisted rich blocks share the same restricted document vocabulary.
function cleanRichHTML(html,documentMode=''){
    const template=document.createElement('template');
    template.innerHTML=html;
    const tags=new Set('p div span br strong b em i del s strike u mark sub sup a h1 h2 h3 h4 h5 h6 ul ol li table thead tbody tfoot tr th td blockquote pre code hr'.split(' '));
    const styles=['color','background-color','font-family','font-size','font-weight','font-style','text-decoration-line',
        'text-align','vertical-align','white-space','list-style-type','border-color','border-width','border-style',
        'border-collapse','padding','line-height','writing-mode'];
    function clean(node){
        if(node.nodeType===3)return document.createTextNode(node.data);
        if(node.nodeType!==1)return document.createDocumentFragment();
        const tag=node.localName;
        if(tag==='math'){
            const source=node.getAttribute('aria-label')||node.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
            if(!source)return document.createTextNode(node.textContent);
            const math=document.createElement('template');
            math.innerHTML=renderMath(source,node.getAttribute('display')==='block');
            return math.content;
        }
        if(['script','style','iframe','object','embed','svg','template','link','meta','head','noscript'].includes(tag))return document.createDocumentFragment();
        const mdUrl=documentMode&&node.getAttribute('data-md-url');
        if(tag==='img'){
            const alt=node.getAttribute('alt')||'';
            if(!mdUrl)return document.createTextNode(alt);
            const img=document.createElement('img');
            img.alt=alt;img.dataset.mdUrl=mdUrl;
            if(documentMode==='render'){
                const src=hrefFor(mdUrl,true);
                if(src)img.src=src;
            }
            return img;
        }
        const el=tags.has(tag)?document.createElement(tag):tag==='font'?document.createElement('span'):document.createDocumentFragment();
        if(el.nodeType===1){
            if(['ltr','rtl','auto'].includes(node.dir))el.dir=node.dir;
            if(node.hasAttribute('align'))el.style.textAlign=node.getAttribute('align');
            if(node.hasAttribute('bgcolor'))el.style.backgroundColor=node.getAttribute('bgcolor');
            if(tag==='font'){
                el.style.color=node.getAttribute('color')||'';
                el.style.fontFamily=node.getAttribute('face')||'';
                el.style.fontSize=['','x-small','small','medium','large','x-large','xx-large','xxx-large'][Number(node.getAttribute('size'))]||'';
            }
            if(mdUrl&&tag==='a')el.dataset.mdUrl=mdUrl;
            if(documentMode&&/^h[1-6]$/.test(tag)&&node.id)el.id=node.id;
            const url=mdUrl&&tag==='a'?hrefFor(mdUrl):node.getAttribute('href')||'';
            if(tag==='a'&&/^(https?:\/\/|mailto:|#)/i.test(url)&&!/[\u0000-\u0020]/.test(url)){
                el.setAttribute('href',url);el.rel='noopener noreferrer';
                if(!url.startsWith('#'))el.target='_blank';
            }
            for(const name of ['colspan','rowspan','start']){
                const value=node.getAttribute(name);
                if(value&&/^\d{1,4}$/.test(value))el.setAttribute(name,value);
            }
            for(const name of styles){
                const value=node.style?.getPropertyValue(name);
                if(value&&!/[\\;{}@]|(?:url|var|attr|expression)\s*\(/i.test(value))el.style.setProperty(name,value);
            }
        }
        for(const child of node.childNodes)el.append(clean(child));
        return el;
    }
    const output=document.createElement('div');
    for(const child of template.content.childNodes)output.append(clean(child));
    return output.innerHTML;
}

function richSource(node){
    const html=cleanRichHTML(node.outerHTML,'store').replace(/\r\n?|\n/g,'&#10;');
    return '<div data-easyviewer-rich="1">'+html+'</div>';
}

function richDocumentLinks(source){
    const links=[];
    for(const match of source.matchAll(/^<div data-easyviewer-rich="1">(.+)<\/div>\r?$/gm)){
        const template=document.createElement('template');
        template.innerHTML=match[1];
        for(const item of template.content.querySelectorAll('img[data-md-url],a[data-md-url]'))links.push(item.dataset.mdUrl);
    }
    return links;
}

function visualMarkdown(node,original=''){
    if(node.nodeType===3)return node.data.replace(/\u00a0/g,' ').replace(/&(?=#?\w+;)/g,'&amp;')
        .replace(/([\\*_\x60~$[\]])/g,'\\$1').replace(/\t/g,'&#9;');
    const children=()=>Array.from(node.childNodes,n=>visualMarkdown(n)).join('');
    const tag=node.localName;
    if(node.matches?.('[dir],[style]:not(td):not(th),u,mark,sub,sup')||node.querySelector?.('[dir],[style]:not(td):not(th),u,mark,sub,sup,[colspan],[rowspan],li ul,li ol')
        ||node.matches?.('div')&&node.querySelector('p,div,h1,h2,h3,h4,h5,h6,ol,ul,table,pre,blockquote')
        ||Array.from(node.querySelectorAll?.('td[style],th[style]')||[]).some(cell=>Array.from(cell.style).some(name=>name!=='text-align'))){
        return richSource(node);
    }
    if(/^h[1-6]$/.test(tag))return '#'.repeat(Number(tag[1]))+' '+children();
    switch(tag){
        case 'strong':case 'b':return '**'+children()+'**';
        case 'em':case 'i':return '*'+children()+'*';
        case 's':case 'strike':case 'del':return '~~'+children()+'~~';
        case 'br':return '\n';
        case 'p':{
            if(node.childNodes.length===1&&node.firstChild.nodeName==='BR')return '';
            return children().replace(/^([ \t]*)([><]|#(?=#{0,5}\s)|[+*-](?=\s)|\d+(?=[.)]\s))/gm,(_,space,mark)=>space+'&#'+mark.charCodeAt(0)+';'+mark.slice(1));
        }
        case 'code':return '\x60'+node.textContent+'\x60';
        case 'pre':{
            const fence=original.match(/^ *([\x60~]{3,}[^\n\r]*)/)?.[1]||'\x60\x60\x60';
            return fence+'\n'+node.innerText+'\n'+fence.match(/^[\x60~]+/)[0];
        }
        case 'a':return '['+children()+']('+ (node.dataset.mdUrl||node.getAttribute('href')||'')+')';
        case 'img':return '!['+node.alt+']('+(node.dataset.mdUrl||node.getAttribute('src')||'')+')';
        case 'math':{
            const delim=node.getAttribute('display')==='block'?'$$':'$';
            return delim+node.getAttribute('aria-label')+delim;
        }
        case 'hr':return '---';
        case 'ol':case 'ul':return Array.from(node.children,(li,i)=>
            (tag==='ol'?(Number(node.getAttribute('start')||1)+i)+'. ':'- ')+visualMarkdown(li)).join('\n');
        case 'blockquote':return Array.from(node.childNodes,n=>visualMarkdown(n)).join('\n').split('\n').map(s=>'> '+s).join('\n');
        case 'table':{
            const rows=Array.from(node.rows);
            if(!rows.length)return '';
            if(rows.some(row=>row.cells.length!==rows[0].cells.length)||!rows[0].querySelector('th'))return richSource(node);
            const line=values=>'| '+values.join(' | ')+' |';
            const data=rows.map(row=>line(Array.from(row.cells,cell=>visualMarkdown(cell).trim().replace(/\|/g,'\\|').replace(/\n/g,' '))));
            data.splice(1,0,line(Array.from(rows[0].cells,c=>({left:':---',center:':---:',right:'---:'})[c.style.textAlign]||'---')));
            return data.join('\n');
        }
        default:return node.childNodes.length===1&&node.firstChild.nodeName==='BR'?'':children();
    }
}
