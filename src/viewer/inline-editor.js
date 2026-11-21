'use strict';

// Keep original separators and unedited source intact. The renderer supplies block boundaries.
function editableMarkdown(text) {
    const starts=[0],ends=[];
    for(const newline of text.matchAll(/\r\n?|\n/g)){
        ends.push(newline.index);
        starts.push(newline.index+newline[0].length);
    }
    ends.push(text.length);
    const parts=[];
    let offset=0;
    for(const block of markdownBlocks(text)){
        const start=starts[block.start],end=ends[block.end-1];
        if(start>offset)parts.push(text.slice(offset,start));
        parts.push({source:text.slice(start,end)});
        offset=end;
    }
    if(!parts.length)return [{source:text}];
    if(offset<text.length)parts.push(text.slice(offset));
    return parts;
}

function inlineHint(){return label('/를 눌러 블록을 삽입하세요','Press / to insert a block');}

function appendPrompt(){
    const button=document.createElement('button');
    button.type='button';
    button.className='inline-append';
    button.textContent=inlineHint();
    return button;
}

function* selectedTextRuns(range){
    const root=range.commonAncestorContainer;
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    for(let text=root.nodeType===3?root:walker.nextNode();text;text=walker.nextNode()){
        if(!range.intersectsNode(text)||text.parentElement.closest('[contenteditable=false],math'))continue;
        const start=text===range.startContainer?range.startOffset:0;
        const end=text===range.endContainer?range.endOffset:text.length;
        if(end>start)yield {text,start,end};
    }
}

function mountInlineEditor(article,path,draft,onChange){
    article.classList.add('inline-document');
    const newline=draft.text.match(/\r\n?|\n/)?.[0]||'\n';
    if(isPlainText(path)){
        article.classList.add('inline-txt');
        const field=document.createElement('textarea');
        field.className='inline-field inline-plain-field';
        field.setAttribute('aria-label',label('문서 내용','Document text'));
        field.spellcheck=false;
        field.value=draft.text;
        article.append(field);
        let composing=false;
        field.oninput=()=>onChange(field.value.replace(/\n/g,newline));
        field.oncompositionstart=()=>{composing=true;};
        field.oncompositionend=()=>{composing=false;};
        function restoreFocus(pos){field.focus();field.setSelectionRange(pos.start,pos.end);}
        return {isComposing:()=>composing,hasOpenMenu:()=>false,showPlainText:()=>{},
            location:includeLast=>includeLast||document.activeElement===field?{start:field.selectionStart,end:field.selectionEnd}:null,
            restoreFocus,focusFirst:()=>restoreFocus({start:0,end:0})};
    }

    const host=document.createElement('div');
    host.className='visual-editor';
    host.contentEditable='true';
    host.spellcheck=false;
    host.setAttribute('role','textbox');
    host.setAttribute('aria-multiline','true');
    host.dataset.placeholder=inlineHint();
    host.setAttribute('aria-label',label('문서 내용','Document text'));
    const append=appendPrompt();
    article.append(host,append);
    const originals=new WeakMap();
    let gap='',count=0,transient=null,composing=false,menu=null,lastRange=null,plainOnce=false,pasting=false;
    function paragraph(){const p=document.createElement('p');p.append(document.createElement('br'));return p;}
    for(const part of editableMarkdown(draft.text)){
        if(typeof part==='string'){gap+=part;continue;}
        const template=document.createElement('template');
        template.innerHTML=render(part.source);
        const block=template.content.firstElementChild||paragraph();
        block.querySelectorAll('math,img,.math-fallback').forEach(el=>el.setAttribute('contenteditable','false'));
        host.append(block);
        originals.set(block,{index:count++,gap,source:part.source,html:block.outerHTML});
        gap='';
    }
    const trailing=gap;
    function sync(){
        const pieces=[];
        let previous=-1;
        for(const node of host.childNodes){
            const info=originals.get(node);
            const query=node===menu?.block&&menu.matches.length;
            const source=query?'':info&&node.outerHTML===info.html?info.source:
                (info?.source.startsWith('<div data-easyviewer-rich="1">')?richSource(node):visualMarkdown(node,info?.source)).replace(/\r\n?|\n/g,newline);
            if(node===transient&&!source)continue;
            const separator=info&&info.index===previous+1?info.gap:pieces.length?newline+newline:'';
            pieces.push(separator+source);
            previous=info?.index??-2;
        }
        append.hidden=!host.lastElementChild?.textContent&& !host.lastElementChild?.querySelector('table,img,math,hr');
        onChange(pieces.join('')+trailing);
    }
    function selectionRange(){
        const sel=getSelection();
        if(!sel.rangeCount)return null;
        const r=sel.getRangeAt(0);
        return host.contains(r.commonAncestorContainer)?r:null;
    }
    function blockAt(node){
        while(node&&node.parentNode!==host)node=node.parentNode;
        return node?.nodeType===1?node:null;
    }
    function setRange(range){
        host.focus({preventScroll:true});
        const sel=getSelection();sel.removeAllRanges();sel.addRange(range);
        lastRange=range.cloneRange();
    }
    function point(node,offset){
        const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
        let text;
        while((text=walker.nextNode())){
            if(offset<=text.length)return [text,offset];
            offset-=text.length;
        }
        return [node,node.childNodes.length&&node.lastChild.nodeName==='BR'?node.childNodes.length-1:node.childNodes.length];
    }
    function caret(node,offset=0){
        const r=document.createRange();r.setStart(...point(node,offset));r.collapse(true);setRange(r);
    }
    function location(includeLast=false){
        const range=selectionRange()||(includeLast?lastRange:null);
        if(!range||(!includeLast&&document.activeElement!==host))return null;
        function endpoint(node,offset){
            const block=blockAt(node)||host.firstElementChild;
            if(!block)return {index:0,offset:0};
            const cell=(node.nodeType===1?node:node.parentElement)?.closest('th,td');
            const r=document.createRange();r.selectNodeContents(cell||block);
            if(block.contains(node))r.setEnd(node,offset);else r.collapse(true);
            return {index:[...host.children].indexOf(block),cell:cell?[...block.querySelectorAll('th,td')].indexOf(cell):-1,offset:r.toString().length};
        }
        return {from:endpoint(range.startContainer,range.startOffset),to:endpoint(range.endContainer,range.endOffset)};
    }
    function restoreFocus(pos){
        const r=document.createRange();
        for(const [key,method] of [['from','setStart'],['to','setEnd']]){
            const p=pos[key]||{index:0,offset:0};
            const block=host.children[p.index]||host.lastElementChild||host;
            r[method](...point(block.querySelectorAll('th,td')[p.cell]||block,p.offset));
        }
        setRange(r);
    }
    function formatSelection(property,value,range){
        if(range.collapsed||!host.contains(range.commonAncestorContainer))return;
        setRange(range);
        if(['bold','italic','strikeThrough'].includes(property)){
            if(!value&&document.queryCommandIndeterm(property)&&!document.queryCommandState(property))document.execCommand(property);
            if(document.queryCommandState(property)!==value)document.execCommand(property);
            return;
        }
        if(property==='clear'||property==='link'){
            document.execCommand(property==='clear'?'removeFormat':value?'createLink':'unlink',false,value);
            if(property==='link')for(const a of host.querySelectorAll('a[data-md-url]')){
                if(a.getAttribute('href')!==hrefFor(a.dataset.mdUrl))a.removeAttribute('data-md-url');
            }
            sync();
            return;
        }
        if(property==='direction'){
            const blocks=new Set();
            for(const {text} of selectedTextRuns(range)){
                const block=text.parentElement.closest('li,p,h1,h2,h3,h4,h5,h6,td,th,pre,blockquote')||blockAt(text);
                if(block)blocks.add(block);
            }
            for(const block of blocks){
                block.dir=value==='vertical-rl'?'ltr':value;
                block.style.writingMode=value==='vertical-rl'?value:'';
            }
            sync();
            return;
        }
        // Format text runs separately so a selection can cross links, list items and table cells.
        const position=location();
        const runs=[];
        for(const {text,start,end} of selectedTextRuns(range)){
            const part=document.createRange();part.setStart(text,start);part.setEnd(text,end);runs.push(part);
        }
        pasting=true;
        try{
            for(const part of runs.reverse()){
                let replacement=document.createElement('span');
                replacement.style[property]=value;
                replacement.textContent=part.toString();
                // Edge inserts HTML with its own formatting, independent of the replaced run.
                for(let el=part.startContainer.parentElement;el?.matches('a,b,strong,i,em,s,strike,del,u,mark,sub,sup,span,code,font');el=el.parentElement){
                    const wrapper=el.cloneNode(false);
                    wrapper.append(replacement);replacement=wrapper;
                }
                setRange(part);document.execCommand('insertHTML',false,replacement.outerHTML);
            }
        }finally{pasting=false;}
        restoreFocus(position);sync();
    }
    append.onclick=()=>{
        const p=paragraph();host.append(p);transient=p;append.hidden=true;caret(p);
    };
    append.hidden=!host.textContent&&!host.querySelector('table,img,math,hr');
    function currentBlock(){return blockAt(selectionRange()?.startContainer)||host.lastElementChild;}
    function replaceBlock(block,el){
        block.replaceWith(el);if(block===transient)transient=el;
        caret(el.querySelector('li,th,td')||el);sync();
    }
    function insertTable(){
        const table=document.createElement('table'),head=table.createTHead().insertRow(),row=table.createTBody().insertRow();
        for(let i=1;i<=2;i++){
            const th=document.createElement('th');th.textContent=label('제목 ','Heading ')+i;
            head.append(th);row.insertCell().append(document.createElement('br'));
        }
        const r=selectionRange()||(lastRange&&host.contains(lastRange.commonAncestorContainer)?lastRange:null);
        const block=blockAt(r?.startContainer)||host.lastElementChild;
        if(!block){host.append(table);}
        else if(!block.textContent||block===menu?.block){block.replaceWith(table);}
        else if(r&&block.matches('p,div')&&block.contains(r.endContainer)){
            r.deleteContents();const tail=r.cloneRange();tail.setEnd(block,block.childNodes.length);
            const after=paragraph();after.replaceChildren(tail.extractContents());
            block.after(table);if(after.hasChildNodes())table.after(after);
            if(!block.hasChildNodes())block.remove();
        }else block.after(table);
        caret(head.cells[0]);sync();
    }

    const commands=[
        ['text',label('텍스트','Text'),'T','', '본문 paragraph'],
        ...[1,2,3,4,5,6].map(i=>['h'+i,label('제목 ','Heading ')+i,'H'+i,'#'.repeat(i),'제목'+i]),
        ['bullet',label('글머리 기호 목록','Bulleted list'),'•','-','목록 리스트'],
        ['number',label('번호 목록','Numbered list'),'1.','1.','번호 목록 ordered'],
        ['table',label('표','Table'),'▦','|','표 테이블']
    ];
    function closeMenu(){
        if(!menu)return;
        menu.panel.remove();menu=null;
        host.removeAttribute('aria-controls');host.removeAttribute('aria-activedescendant');
    }
    function choose(id){
        const block=menu?.block||currentBlock();
        closeMenu();block.replaceChildren();
        if(id==='table'){insertTable();return;}
        const type=id==='text'?'p':id==='bullet'?'ul':id==='number'?'ol':id;
        const el=document.createElement(type);
        const leaf=['ol','ul'].includes(type)?el.appendChild(document.createElement('li')):el;
        leaf.append(document.createElement('br'));replaceBlock(block,el);
    }
    function select(index){
        const options=[...menu.list.children];
        if(!options.length)return;
        menu.index=(index+options.length)%options.length;
        options.forEach((el,i)=>el.setAttribute('aria-selected',String(i===menu.index)));
        const active=options[menu.index];host.setAttribute('aria-activedescendant',active.id);
        active.scrollIntoView({block:'nearest'});
    }
    function updateMenu(block){
        if(!menu){
            const panel=document.createElement('div');panel.className='inline-palette visual-palette';
            const title=document.createElement('strong');title.textContent=label('기본 블록','Basic blocks');
            const list=document.createElement('div');list.className='inline-options';list.id='block-options';list.setAttribute('role','listbox');
            const close=document.createElement('button');close.textContent=label('메뉴 닫기','Close menu')+'　Esc';
            close.onclick=cancelMenu;
            panel.onpointerdown=e=>{if(e.target.closest('button'))e.preventDefault();};
            panel.append(title,list,close);article.append(panel);
            menu={panel,list,block,index:0,matches:[]};host.setAttribute('aria-controls',list.id);
        }
        const query=block.textContent.slice(1).trim().toLowerCase();
        menu.matches=commands.filter(command=>command.some(x=>x.toLowerCase().includes(query)));
        menu.list.replaceChildren();
        for(const [id,name,icon,hint] of menu.matches){
            const button=document.createElement('button');button.type='button';button.tabIndex=-1;button.id='inline-option-'+id;
            button.setAttribute('role','option');
            const symbol=document.createElement('span');symbol.className='command-icon';symbol.textContent=icon;
            const key=document.createElement('kbd');key.textContent=hint;
            button.append(symbol,name,key);button.onclick=()=>choose(id);menu.list.append(button);
        }
        if(!menu.matches.length)menu.list.textContent=label('일치하는 블록이 없습니다','No matching blocks');
        const rect=block.getBoundingClientRect(),bounds=article.getBoundingClientRect();
        menu.panel.style.left=Math.max(0,rect.left-bounds.left)+'px';
        menu.panel.style.top=(rect.bottom-bounds.top+4)+'px';
        menu.panel.style.setProperty('--palette-space','200px');
        if(rect.bottom+menu.panel.offsetHeight>innerHeight&&rect.top>menu.panel.offsetHeight)
            menu.panel.style.top=(rect.top-bounds.top-menu.panel.offsetHeight-4)+'px';
        select(0);
    }
    function cancelMenu(){
        if(!menu)return;
        const block=menu.block;closeMenu();block.replaceChildren(document.createElement('br'));caret(block);sync();
    }


    function splitLine(block,leaf,r){
        if(!block.contains(r.endContainer))return false;
        if(leaf.matches('li')&&!leaf.textContent){
            const p=paragraph(),list=leaf.parentElement;
            const rest=list.cloneNode(false);
            while(leaf.nextElementSibling)rest.append(leaf.nextElementSibling);
            list.after(p);if(rest.children.length)p.after(rest);leaf.remove();
            if(!list.children.length)list.remove();caret(p);return true;
        }
        r.deleteContents();
        const tail=r.cloneRange();tail.setEnd(leaf,leaf.childNodes.length);
        const next=document.createElement(leaf.matches('li')?'li':'p');
        next.append(tail.extractContents());
        if(!next.textContent&&!next.querySelector('img,math'))next.replaceChildren(document.createElement('br'));
        if(!leaf.hasChildNodes())leaf.append(document.createElement('br'));
        leaf.after(next);caret(next);return true;
    }

    function formattedShortcut(){
        const r=selectionRange(),text=r?.endContainer;
        if(!r?.collapsed||text.nodeType!==3||r.endOffset!==text.length||
            text.parentElement.closest('code,pre,a,math,strong,em,del'))return;
        const match=text.data.match(/(\*\*[^*\n]+\*\*|~~[^~\n]+~~|\x60[^\x60\n]+\x60|\$[^$\n]+\$)$/);
        if(!match)return;
        const el=document.createElement('template');el.innerHTML=inline(match[1]);
        if(!el.content.firstElementChild)return;
        el.content.querySelectorAll('math').forEach(math=>math.setAttribute('contenteditable','false'));
        const after=document.createTextNode('');
        const cut=text.splitText(match.index);
        cut.replaceWith(el.content,after);
        const next=document.createRange();next.setStart(after,0);next.collapse(true);setRange(next);
    }
    host.oncompositionstart=()=>{composing=true;};
    host.oncompositionend=()=>{composing=false;handleInput();};
    function handleInput(){
        if(!host.firstChild||host.firstChild===host.lastChild&&host.firstChild.nodeName==='BR'){
            const p=paragraph();host.replaceChildren(p);caret(p);
        }else if(!composing&&Array.from(host.childNodes).some(n=>n.nodeType===3)){
            // Chromium can leave bare text at the root after replacing a select-all range.
            const selection=selectionRange(),end=selection?.endContainer,offset=selection?.endOffset;
            for(const node of [...host.childNodes]){
                if(node.nodeType!==3)continue;
                const p=document.createElement('p');node.replaceWith(p);p.append(node);
            }
            if(end?.nodeType===3&&host.contains(end)){const r=document.createRange();r.setStart(end,offset);r.collapse(true);setRange(r);}
        }
        const block=currentBlock();
        if(!composing&&!pasting)formattedShortcut();
        if(!pasting&&block?.matches('p,div')&&!block.children.length&&/^\/[^/\n]*$/.test(block.textContent)){
            updateMenu(block);
        }else closeMenu();
        sync();
    }
    host.oninput=handleInput;
    host.onkeydown=e=>{
        if(composing||e.isComposing||e.keyCode===229)return;
        plainOnce=(e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='v';
        if(menu){
            if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancelMenu();return;}
            if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();select(menu.index+(e.key==='ArrowDown'?1:-1));return;}
            const item=menu.matches[menu.index];
            if(item&&(['Tab','Enter'].includes(e.key)||(e.key===' '&&menu.block.textContent==='/'+item[0]))){
                e.preventDefault();choose(item[0]);return;
            }
        }
        const r=selectionRange();if(!r)return;
        const node=r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement;
        const block=blockAt(node);if(!block)return;
        const shortcut=e.key===' '&&block.matches('p,div')&&r.collapsed&&block.textContent.match(/^(#{1,6}|[-+*]|1\.)$/);
        if(shortcut){e.preventDefault();choose(shortcut[1][0]==='#'?'h'+shortcut[1].length:shortcut[1]==='1.'?'number':'bullet');return;}
        const cell=node.closest('th,td');
        if(cell&&(e.key==='Tab'||e.key==='Enter'&&!e.shiftKey)){
            const cells=[...cell.closest('table').querySelectorAll('th,td')],next=cells[cells.indexOf(cell)+(e.shiftKey?-1:1)];
            if(next){e.preventDefault();caret(next);}
            else if(e.key==='Enter'){e.preventDefault();const p=paragraph();block.after(p);caret(p);sync();}
            return;
        }
        if(e.key==='Enter'&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
            const leaf=node.closest('li,p,h1,h2,h3,h4,h5,h6');
            if(leaf&&splitLine(block,leaf,r)){e.preventDefault();closeMenu();sync();}
        }
    };
    host.onkeyup=()=>{plainOnce=false;lastRange=selectionRange()?.cloneRange()||lastRange;};
    host.onpointerup=()=>{lastRange=selectionRange()?.cloneRange()||lastRange;};
    host.onblur=()=>{
        lastRange=selectionRange()?.cloneRange()||lastRange;
        if(menu?.matches.length)menu.block.replaceChildren(document.createElement('br'));
        closeMenu();
    };
    host.onpaste=e=>{
        const data=e.clipboardData;if(!data)return;
        e.preventDefault();
        const literal=plainOnce||pastePlainByDefault||!!selectionRange()?.startContainer.parentElement?.closest('pre,code');
        plainOnce=false;
        const html=!literal&&data.getData('text/html');
        const clean=html&&cleanRichHTML(html);
        pasting=true;
        try{
            if(clean)document.execCommand('insertHTML',false,clean);
            else document.execCommand('insertText',false,data.getData('text/plain'));
        }finally{pasting=false;}
        sync();
    };
    host.ondrop=e=>{if(e.dataTransfer.types.includes('text/html')||e.dataTransfer.types.includes('text/plain')){
        e.preventDefault();
        const r=document.caretRangeFromPoint(e.clientX,e.clientY);
        if(r&&host.contains(r.startContainer))setRange(r);
        document.execCommand('insertText',false,e.dataTransfer.getData('text/plain'));
    }};
    host.onclick=e=>{
        // Links remain navigable with Ctrl+click while their labels are editable.
        if(e.target.closest('a')&&!e.ctrlKey&&!e.metaKey){e.preventDefault();e.stopPropagation();}
    };
    host.ondblclick=e=>{
        const math=e.target.closest('math');
        if(!math)return;
        const latex=prompt(label('수식 수정','Edit equation'),math.getAttribute('aria-label'));
        if(latex===null||!math.isConnected)return;
        const template=document.createElement('template');
        template.innerHTML=renderMath(latex,math.getAttribute('display')==='block');
        template.content.firstElementChild?.setAttribute('contenteditable','false');
        math.replaceWith(template.content);sync();
    };
    return {insertTable,location,restoreFocus,formatSelection,focusFirst:()=>caret(host.firstElementChild||host),
        isComposing:()=>composing,hasOpenMenu:()=>!!menu||!!document.activeElement?.closest('.text-format-menu')};
}

// Keep the selected text available while the user operates a native select or number input.
(()=>{
    const panel=document.createElement('div');
    panel.className='text-format-menu';
    panel.setAttribute('role','group');
    panel.hidden=true;
    const family=document.createElement('select'),size=document.createElement('input');
    family.id='selectionFont';size.id='selectionSize';size.type='number';
    size.min='1';size.max='512';size.step='any';
    const sizesPreset=document.createElement('select');sizesPreset.id='selectionSizes';
    sizesPreset.add(new Option('pt',''));
    for(const pt of [10,12,14,16,18,24,32,48,72])sizesPreset.add(new Option(pt+' pt',pt));
    const bold=document.createElement('button'),italic=document.createElement('button');
    bold.type=italic.type='button';bold.textContent='B';italic.textContent='I';
    function button(id,text){
        const el=document.createElement('button');el.type='button';el.id=id;el.textContent=text;
        el.onmousedown=e=>e.preventDefault();
        return el;
    }
    const marker=button('selectionHighlight',''),colors=button('highlightColors','▾'),more=button('formatMore','···');
    marker.innerHTML='<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="m5 11 7-8 4 4-7 8-4-4Zm0 0-2 5 5-1"/></svg>';
    const palette=document.createElement('div'),extras=document.createElement('div');
    palette.className='format-popover highlight-palette';extras.className='format-popover format-extras';
    palette.id='highlightPalette';extras.id='formatExtras';
    const repeat=button('repeatFormat',''),strike=button('selectionStrike',''),link=button('selectionLink',''),clear=button('selectionClear','');
    repeat.setAttribute('aria-keyshortcuts','F4');
    const ink=document.createElement('input');ink.type='color';ink.id='selectionInk';
    const direction=document.createElement('select');direction.id='selectionDirection';
    function row(control){
        const row=document.createElement('label');row.append(document.createElement('span'),control);return row;
    }
    const inkRow=row(ink),dirRow=row(direction);
    extras.append(repeat,inkRow,strike,link,dirRow,clear);
    panel.append(bold,italic,marker,colors,family,size,sizesPreset,more,palette,extras);
    for(const [toggle,box] of [[colors,palette],[more,extras]]){
        toggle.setAttribute('aria-controls',box.id);toggle.setAttribute('aria-expanded','false');
        toggle.onclick=()=>{const open=box.hidden;closePopovers();if(open){box.hidden=false;toggle.setAttribute('aria-expanded','true');position();box.querySelector('button:not(:disabled),input,select')?.focus();}};
    }
    function closePopovers(){
        palette.hidden=extras.hidden=true;
        colors.setAttribute('aria-expanded','false');more.setAttribute('aria-expanded','false');
    }
    closePopovers();
    document.body.append(panel);
    let owner,range,language,dragging=false,applying=false,previousRange,previousOwner,dismissed,rightClick=false;
    let previous=new Map(),highlight='#ffe382';
    marker.style.setProperty('--marker',highlight);
    function hide(){panel.hidden=true;owner=null;range=null;closePopovers();}
    function apply(property,value){
        if(applying||!owner?.isConnected||!range)return;
        const editor=draftFor(activeDocument)?.editor;
        if(!editor?.formatSelection)return;
        const same=owner===previousOwner&&previousRange&&range.compareBoundaryPoints(Range.START_TO_START,previousRange)===0
            &&range.compareBoundaryPoints(Range.END_TO_END,previousRange)===0;
        const changes=property==='repeat'?previous:new Map([[property,value]]);
        if(!changes.size)return;
        applying=true;
        try{
            closePopovers();
            for(const [key,setting] of changes){
                editor.formatSelection(key,setting,range);
                const sel=getSelection();
                if(!sel.rangeCount||!owner.contains(sel.getRangeAt(0).commonAncestorContainer))break;
                range=sel.getRangeAt(0).cloneRange();
            }
            if(property!=='link'){
                if(property!=='repeat'){
                    if(!same||property==='clear')previous=new Map();
                    previous.set(property,value);
                }
                previousOwner=owner;previousRange=range.cloneRange();
                repeat.disabled=false;
            }
        }
        finally{applying=false;}
        refresh();
    }
    repeat.disabled=true;repeat.onclick=()=>apply('repeat');
    bold.onclick=()=>apply('bold',bold.getAttribute('aria-pressed')!=='true');
    italic.onclick=()=>apply('italic',italic.getAttribute('aria-pressed')!=='true');
    strike.onclick=()=>apply('strikeThrough',strike.getAttribute('aria-pressed')!=='true');
    marker.onclick=()=>apply('backgroundColor',highlight);
    clear.onclick=()=>apply('clear',true);
    ink.onchange=()=>apply('color',ink.value);
    direction.onchange=()=>{if(direction.value)apply('direction',direction.value);};
    link.onclick=()=>{
        const url=prompt(label('링크 주소 (비우면 링크 제거)','Link URL (leave blank to remove)'),'https://');
        if(url===null)return;
        if(url.trim()&&!/^(https?:\/\/|mailto:|#)[^\s\x00-\x1f]+$/i.test(url.trim())){
            alert(label('웹 주소, 메일 주소(mailto:) 또는 # 문서 링크를 입력하세요.','Enter an HTTP, HTTPS, mailto: or # link.'));
            return;
        }
        apply('link',url.trim());
    };
    for(const button of [bold,italic])button.onmousedown=e=>e.preventDefault();
    family.onchange=()=>apply('fontFamily',family.value);
    const applySize=()=>{if(size.value&&size.checkValidity())apply('fontSize',size.valueAsNumber+'pt');};
    size.onchange=applySize;
    size.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applySize();}};
    sizesPreset.onchange=()=>{if(sizesPreset.value)apply('fontSize',sizesPreset.value+'pt');sizesPreset.value='';};
    function localize(){
        if(language===selectedLanguage)return;
        language=selectedLanguage;
        panel.setAttribute('aria-label',label('선택한 글자 서식','Selected text formatting'));
        for(const [el,ko,en] of [[bold,'굵게','Bold'],[italic,'기울임','Italic'],[family,'글꼴','Font'],[size,'글자 크기 (pt)','Font size (pt)']]){
            el.title=label(ko,en);el.setAttribute('aria-label',el.title);
        }
        for(const [el,ko,en] of [[marker,'형광펜','Highlight'],[colors,'형광펜 색 선택','Highlight colors'],[more,'추가 서식','More formatting'],[sizesPreset,'추천 글자 크기','Preset font sizes']]){
            el.title=label(ko,en);el.setAttribute('aria-label',el.title);
        }
        repeat.textContent=label('지난 서식 적용','Apply last formatting');
        const key=document.createElement('kbd');key.textContent='F4';repeat.append(key);
        strike.textContent=label('취소선','Strikethrough');link.textContent=label('링크…','Link…');clear.textContent=label('서식 지우기','Clear formatting');
        inkRow.firstChild.textContent=label('글자색','Text color');dirRow.firstChild.textContent=label('쓰기 방향','Writing direction');
        direction.replaceChildren(new Option(label('선택','Choose'),''),new Option(label('자동','Auto'),'auto'),
            new Option(label('왼쪽 → 오른쪽','Left to right'),'ltr'),new Option(label('오른쪽 → 왼쪽','Right to left'),'rtl'),
            new Option(label('세로쓰기','Vertical'),'vertical-rl'));
        palette.replaceChildren();
        for(const [color,ko,en] of [['#ffe382','노랑','Yellow'],['#a7e3aa','초록','Green'],['#a9d7ff','파랑','Blue'],['#ffb9c8','분홍','Pink'],['#d8b8fb','보라','Purple']]){
            const swatch=button('','');swatch.style.setProperty('--marker',color);
            swatch.title=label(ko,en);swatch.setAttribute('aria-label',swatch.title);
            swatch.onclick=()=>{highlight=color;marker.style.setProperty('--marker',color);apply('backgroundColor',color);};
            palette.append(swatch);
        }
        family.replaceChildren(new Option(label('글꼴','Font'),''));
        for(const [font,ko] of [['Malgun Gothic','맑은 고딕'],['Batang','바탕'],['Gulim','굴림'],['Gungsuh','궁서'],
            ['Segoe UI','Segoe UI'],['Arial','Arial'],['Georgia','Georgia'],['Consolas','Consolas']]){
            family.add(new Option(label(ko,font),font));
        }
    }
    function position(){
        if(panel.hidden)return;
        if(!owner?.isConnected)return hide();
        const box=range.getBoundingClientRect(),view=owner.closest('main').getBoundingClientRect();
        if(box.bottom<view.top||box.top>view.bottom)return hide();
        const w=panel.offsetWidth,h=panel.offsetHeight;
        panel.style.left=Math.max(4,Math.min((box.left+box.right-w)/2,innerWidth-w-4))+'px';
        const y=box.top-h-7;
        panel.style.top=Math.min(innerHeight-h-4,Math.max(4,y>=view.top?y:box.bottom+7))+'px';
        for(const box of [extras,palette])if(!box.hidden){
            const bounds=panel.getBoundingClientRect();
            box.classList.toggle('opens-up',innerHeight-bounds.bottom<box.offsetHeight+8&&bounds.top>innerHeight-bounds.bottom);
        }
    }
    function refresh(){
        if(owner&&!owner.isConnected)hide();
        if(applying||dragging||rightClick||panel.contains(document.activeElement))return;
        const sel=getSelection(),r=sel.rangeCount&&sel.getRangeAt(0);
        if(!r||r.collapsed||!r.toString().trim())return hide();
        if(dismissed&&r.compareBoundaryPoints(Range.START_TO_START,dismissed)===0&&r.compareBoundaryPoints(Range.END_TO_END,dismissed)===0)return hide();
        dismissed=null;
        const el=r.commonAncestorContainer.nodeType===1?r.commonAncestorContainer:r.commonAncestorContainer.parentElement;
        owner=el.closest('.visual-editor');
        if(!owner||document.activeElement!==owner||el.closest('[contenteditable=false]'))return hide();
        range=r.cloneRange();
        localize();
        const fonts=new Set(),sizes=new Set();
        for(const {text} of selectedTextRuns(r)){
            const style=getComputedStyle(text.parentElement);
            fonts.add(style.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g,''));
            sizes.add(Math.round(parseFloat(style.fontSize)*0.75*10)/10);
            if(fonts.size>1&&sizes.size>1)break;
        }
        if(!fonts.size)return hide();
        const font=fonts.size===1?[...fonts][0]:'';
        family.options[0].textContent=fonts.size>1?label('혼합','Mixed'):label('글꼴','Font');
        family.querySelector('[data-current]')?.remove();
        if(font&&![...family.options].some(opt=>opt.value.toLowerCase()===font.toLowerCase())){
            const opt=new Option(font,font);opt.dataset.current='';family.add(opt);
        }
        family.value=[...family.options].find(opt=>opt.value.toLowerCase()===font.toLowerCase())?.value||'';
        size.value=sizes.size===1?String([...sizes][0]):'';
        size.placeholder=label('혼합','Mixed');
        bold.setAttribute('aria-pressed',String(document.queryCommandState('bold')));
        italic.setAttribute('aria-pressed',String(document.queryCommandState('italic')));
        strike.setAttribute('aria-pressed',String(document.queryCommandState('strikeThrough')));
        direction.value='';
        panel.hidden=false;position();
    }
    document.addEventListener('selectionchange',refresh);
    document.addEventListener('pointerdown',e=>{
        if(panel.contains(e.target))return;
        dismissed=null;rightClick=e.button===2;
        dragging=!rightClick&&!!e.target.closest('.visual-editor');hide();
    },true);
    document.addEventListener('pointerup',()=>{dragging=false;requestAnimationFrame(refresh);});
    document.addEventListener('pointercancel',()=>{dragging=false;hide();});
    document.addEventListener('focusin',e=>{
        if(!panel.contains(e.target)&&!e.target.closest('.visual-editor'))hide();
    });
    document.addEventListener('keydown',e=>{
        rightClick=false;
        if(e.key==='F4'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.isComposing&&previous.size){
            dismissed=null;
            if(!panel.contains(document.activeElement))refresh();
            if(!panel.hidden&&range&&!range.collapsed){
                e.preventDefault();if(!e.repeat)apply('repeat');
            }
            return;
        }
        if(panel.hidden)return;
        if(e.key==='F10'&&e.altKey){e.preventDefault();family.focus();}
        if(e.key==='Escape'){
            e.preventDefault();
            dismissed=range.cloneRange();
            if(panel.contains(document.activeElement)){
                size.value='';owner.focus({preventScroll:true});
                const sel=getSelection();sel.removeAllRanges();sel.addRange(dismissed.cloneRange());
            }
            hide();
        }
    });
    document.addEventListener('scroll',position,true);
    window.addEventListener('resize',position);
})();

// A partial DOM range can start inside bold text, a link or a table cell.
// Carry those ancestors into the HTML flavor while keeping plain text independent.
document.addEventListener('copy',event=>{
    if(!event.clipboardData||event.target.closest?.('input,textarea'))return;
    const sel=getSelection();
    if(!sel.rangeCount||sel.isCollapsed)return;
    const range=sel.getRangeAt(0),ancestor=range.commonAncestorContainer;
    let el=ancestor.nodeType===1?ancestor:ancestor.parentElement;
    const scope=el.closest('.visual-editor,#main article');
    if(!scope||scope.closest('.text-document')||el.closest('.inline-palette'))return;
    let fragment=range.cloneContents();
    if(fragment.querySelector('img')||el.closest('math'))return;
    while(el!==scope){
        const wrapper=el.cloneNode(false);wrapper.append(fragment);fragment=wrapper;el=el.parentElement;
    }
    const container=document.createElement('div');container.append(fragment);
    container.querySelectorAll('button,.inline-palette').forEach(node=>node.remove());
    event.clipboardData.setData('text/plain',sel.toString());
    event.clipboardData.setData('text/html',cleanRichHTML(container.innerHTML));
    event.preventDefault();
});
