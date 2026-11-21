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

function clickOffset(node,event){
    if(!event.detail)return null;
    const caret=document.caretRangeFromPoint?.(event.clientX,event.clientY);
    if(!caret||!node.contains(caret.startContainer))return null;
    const prefix=document.createRange();
    prefix.selectNodeContents(node);
    prefix.setEnd(caret.startContainer,caret.startOffset);
    return prefix.toString().length;
}

function mountInlineEditor(article,path,draft,onChange) {
    const plain=isPlainText(path);
    const newline=draft.text.match(/\r\n?|\n/)?.[0]||'\n';
    const parts=plain?[{source:draft.text}]:editableMarkdown(draft.text);
    let active=null,last=null,composing=false,palette=null,pendingBlock=null;
    const append=plain?null:appendPrompt();
    const headings=Array.from({length:6},(_,i)=>({id:'h'+(i+1),name:label('제목 '+(i+1),'Heading '+(i+1)),
        icon:'H'+(i+1),hint:'#'.repeat(i+1),aliases:'heading 제목'+(i+1)}));
    const commands=[
        {id:'text',name:label('텍스트','Text'),icon:'T',hint:'',aliases:'본문 paragraph'},
        ...headings.slice(0,4),
        {id:'bullet',name:label('글머리 기호 목록','Bulleted list'),icon:'•',hint:'-',aliases:'목록 리스트 bullet list'},
        {id:'number',name:label('번호 목록','Numbered list'),icon:'1.',hint:'1.',aliases:'번호 목록 순서 ordered list'},
        {id:'table',name:label('표','Table'),icon:'▦',hint:'|',aliases:'표 테이블'},
        ...headings.slice(4)
    ];
    article.classList.add('inline-document');
    article.classList.toggle('inline-txt',plain);

    function commit(){
        const saved=pendingBlock&&!pendingBlock.source?parts.slice(0,-2):parts;
        if(append)append.hidden=!parts.findLast(part=>typeof part!=='string')?.source;
        onChange(saved.map(part=>typeof part==='string'?part:part.source).join(''));
    }

    function markdownLine(value){return value.replace(/\r\n?|\n/g,newline);}

    function classify(block) {
        const sections=markdownBlocks(block.source);
        block.kind=sections.length===1?sections[0].kind:'paragraph';
        if(/^ {0,3}#{1,6}[ \t]+[^\r\n]*$/.test(block.source))block.kind='heading';
        return sections.map(section=>section.html).join('\n');
    }

    function renderBlock(block){
        const html=classify(block);
        block.node.innerHTML=html||'<p class="inline-placeholder">'+esc(inlineHint())+'</p>';
    }

    function attachBlock(block,before=null){
        const node=document.createElement('div');
        node.className='inline-block';
        block.node=node;
        node.tabIndex=0;
        renderBlock(block);
        node.onclick=event=>{
            if(event.target.closest('textarea,a,.inline-palette')||!getSelection().isCollapsed)return;
            event.preventDefault();
            const cell=event.target.closest('th,td');
            if(cell&&block.kind==='table')focusBlock(block,cell);
            else if(block.kind==='table')focusBlock(block,node.querySelector('th,td'));
            else focusBlock(block,null,clickOffset(node,event));
        };
        node.onkeydown=event=>{
            if(event.target!==node||event.key!=='Enter')return;
            event.preventDefault();
            focusBlock(block,block.kind==='table'?node.querySelector('th,td'):null);
        };
        article.insertBefore(node,before||(append?.isConnected?append:null));
    }

    function appendBlock(){
        const block=parts.findLast(part=>typeof part!=='string');
        if(!block.source.trim()){focusBlock(block,null,0);return;}
        const trailing=typeof parts.at(-1)==='string'?parts.at(-1):'';
        const breaks=(trailing.match(/\r\n?|\n/g)||[]).length;
        pendingBlock={source:''};
        parts.push(newline.repeat(Math.max(0,2-breaks)),pendingBlock);
        attachBlock(pendingBlock);
        append.hidden=true;
        focusBlock(pendingBlock,null,0);
    }

    function makeField(text){
        const field=document.createElement('textarea');
        field.className='inline-field';
        field.rows=1;
        field.spellcheck=false;
        field.value=text;
        field.setAttribute('aria-label',label('문서 내용','Document text'));
        field.addEventListener('compositionstart',()=>{composing=true;});
        field.addEventListener('compositionend',()=>{composing=false;});
        return field;
    }

    function placeCaret(field,start,end=start){
        field.focus();
        if(start===null||start===undefined)start=end=field.value.length;
        field.setSelectionRange(start,end);
    }

    function focusBlock(block,cell=null,offset=null,end=offset,requestFocus=true){
        if(active?.block===block&&active?.cell===cell){placeCaret(active.field,offset,end);return;}
        if(cell){editCell(block,cell,offset,end);return;}
        if(block.kind==='table')return;
        const field=makeField('');
        const indent=block.kind==='heading'?block.source.match(/^ {0,3}(#{1,6})[ \t]+/):null;
        const state={block,cell:null,field,prefix:indent?.[0]||''};
        field.value=block.source.slice(state.prefix.length);
        if(indent)field.dataset.heading=indent[1].length;
        if(!plain&&!state.prefix)field.placeholder=inlineHint();
        if(plain)field.classList.add('inline-plain-field');
        field.onfocus=()=>{active=state;};
        field.oninput=()=>{
            if(!plain&&!state.prefix&&block.kind==='paragraph'&&(!block.source||palette?.state===state)&&/^\/[^\r\n/]*$/.test(field.value)){
                showPalette(state);
                return;
            }
            hidePalette();
            block.source=state.prefix+markdownLine(field.value);
            commit();
        };
        field.onkeydown=event=>handleBlockKey(event,state);
        field.onblur=()=>{
            if(palette?.state===state){hidePalette();field.value=block.source;}
            last=state;
            if(active===state)active=null;
            composing=false;
            if(!plain)renderBlock(block);
        };
        // Let the previous field's blur restore its own markup before activating this block.
        if(requestFocus)document.activeElement?.blur();
        block.node.replaceChildren(field);
        active=state;
        if(requestFocus)placeCaret(field,offset,end);
    }

    function editCell(block,cell,offset,end){
        const rowIndex=cell.parentElement.rowIndex,column=cell.cellIndex;
        const rowLine=rowIndex?rowIndex+1:0;
        const lines=block.source.split(/\r\n?|\n/);
        const values=tableCells(lines[rowLine]);
        const field=makeField(values[column]||'');
        const state={block,cell,field};
        field.setAttribute('aria-label',label('표 셀','Table cell'));
        field.oninput=()=>{
            const value=field.value.replace(/[\r\n]+/g,' ').replace(/(?<!\\)\|/g,'\\|');
            values[column]=value;
            lines[rowLine]='| '+Array.from(values,value=>value||'').join(' | ')+' |';
            const separators=block.source.match(/\r\n?|\n/g)||[];
            block.source=lines.map((line,index)=>line+(separators[index]||'')).join('');
            commit();
        };
        field.onblur=()=>{
            last=state;
            if(active===state)active=null;
            composing=false;
            cell.innerHTML=inline(values[column]||'');
        };
        field.onkeydown=event=>{
            if(event.isComposing||composing||!['Tab','Enter'].includes(event.key))return;
            const cells=[...block.node.querySelectorAll('th,td')];
            const next=cells[cells.indexOf(cell)+(event.shiftKey?-1:1)];
            if(next){event.preventDefault();focusBlock(block,next);}
            else if(!event.shiftKey&&event.key==='Enter'){
                event.preventDefault();
                const index=parts.indexOf(block);
                const nextBlock=parts.slice(index+1).find(part=>typeof part!=='string');
                if(nextBlock)focusBlock(nextBlock,nextBlock.node.querySelector('th,td'),0);
                else addAfter(block,{source:''});
            }else if(event.key==='Enter')event.preventDefault();
        };
        document.activeElement?.blur();
        cell.replaceChildren(field);
        active=state;
        placeCaret(field,offset,end);
    }

    function addAfter(block,next,separator=newline+newline){
        const index=parts.indexOf(block);
        if(block===pendingBlock)pendingBlock=null;
        parts.splice(index+1,0,separator,next);
        const nextNode=parts.slice(index+3).find(part=>typeof part!=='string')?.node;
        attachBlock(next,nextNode||null);
        commit();
        focusBlock(next,next.node.querySelector('th,td'),0);
    }

    function hidePalette(){
        if(!palette)return;
        const {panel,state}=palette;
        panel.remove();
        delete state.block.node.dataset.searchHint;
        state.field.removeAttribute('aria-controls');
        state.field.removeAttribute('aria-activedescendant');
        palette=null;
    }

    function chooseCommand(command,state){
        hidePalette();
        const {field,block}=state;
        field.value='';
        if(command.id==='table'){insertTable();return;}
        if(command.id.startsWith('h')){
            state.prefix=command.hint+' ';
            block.kind='heading';
            field.dataset.heading=command.hint.length;
            field.placeholder=command.name;
        }else if(command.id==='bullet'||command.id==='number'){
            field.value=command.hint+' ';
        }
        field.oninput();
        placeCaret(field,field.value.length);
    }

    function selectOption(index){
        const {buttons,state}=palette;
        if(!buttons.length){state.field.removeAttribute('aria-activedescendant');return;}
        palette.index=(index+buttons.length)%buttons.length;
        buttons.forEach((option,i)=>option.setAttribute('aria-selected',String(i===palette.index)));
        const option=buttons[palette.index];
        state.field.setAttribute('aria-activedescendant',option.id);
        const list=option.parentElement;
        const delta=option.getBoundingClientRect().top-list.getBoundingClientRect().top;
        if(delta<0)list.scrollTop+=delta;
        else if(delta+option.offsetHeight>list.clientHeight)list.scrollTop+=delta+option.offsetHeight-list.clientHeight;
    }

    function showPalette(state){
        const {field,block}=state;
        if(!palette){
            const panel=document.createElement('div');
            panel.className='inline-palette';
            const title=document.createElement('strong');
            title.textContent=label('기본 블록','Basic blocks');
            const list=document.createElement('div');
            list.className='inline-options';
            list.id='inline-block-options';
            list.setAttribute('role','listbox');
            list.setAttribute('aria-label',title.textContent);
            const footer=document.createElement('button');
            footer.type='button';
            footer.tabIndex=-1;
            footer.textContent=label('메뉴 닫기','Close menu');
            const key=document.createElement('kbd');
            key.textContent='Esc';
            footer.append(key);
            footer.onclick=()=>cancelPalette(state);
            panel.onpointerdown=event=>{if(event.target.closest('button'))event.preventDefault();};
            panel.append(title,list,footer);
            block.node.append(panel);
            field.setAttribute('aria-controls',list.id);
            palette={panel,list,state,index:0,buttons:[]};
        }
        const {panel,list}=palette;
        const query=field.value.slice(1).trim().toLowerCase();
        if(field.value==='/')block.node.dataset.searchHint=label('검색어를 입력하세요','Search blocks');
        else delete block.node.dataset.searchHint;
        palette.matches=commands.filter(c=>[c.name,c.id,c.hint,c.aliases].some(value=>value.toLowerCase().includes(query)));
        const literal=palette.matches.length?'':field.value;
        if(block.source!==literal){block.source=literal;commit();}
        list.replaceChildren();
        palette.buttons=palette.matches.map(command=>{
            const button=document.createElement('button');
            button.type='button';
            button.tabIndex=-1;
            button.id='inline-option-'+command.id;
            button.setAttribute('role','option');
            const icon=document.createElement('span');
            icon.className='command-icon';
            icon.textContent=command.icon;
            icon.setAttribute('aria-hidden','true');
            const hint=document.createElement('kbd');
            hint.textContent=command.hint;
            button.append(icon,command.name,hint);
            button.onclick=()=>chooseCommand(command,state);
            list.append(button);
            return button;
        });
        if(!palette.buttons.length)list.textContent=label('일치하는 블록이 없습니다','No matching blocks');
        const rect=field.getBoundingClientRect(),bounds=$('main').getBoundingClientRect();
        const below=bounds.bottom-rect.bottom,above=rect.top-bounds.top;
        const flip=below<300&&above>below;
        panel.classList.toggle('above',flip);
        panel.style.setProperty('--palette-space',Math.max(50,(flip?above:below)-92)+'px');
        selectOption(0);
    }

    function cancelPalette(state){
        hidePalette();
        state.field.value='';
        state.block.source='';
        commit();
    }

    function paletteKey(event,state){
        if(event.key==='Escape'){
            cancelPalette(state);
        }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
            selectOption(palette.index+(event.key==='ArrowDown'?1:-1));
        }else{
            const command=palette.matches[palette.index];
            const exact=command?.id===state.field.value.slice(1).toLowerCase();
            if(command&&(['Tab','Enter'].includes(event.key)||(event.key===' '&&exact))){
                chooseCommand(command,state);
            }else if(!command&&event.key==='Enter'){
                hidePalette();
                state.block.source=markdownLine(state.field.value);
                commit();
                return false;
            }else return false;
        }
        event.preventDefault();
        event.stopPropagation();
        return true;
    }

    function handleBlockKey(event,state){
        const {block,field}=state;
        if(plain||composing||event.isComposing||event.keyCode===229)return;
        if(palette&&paletteKey(event,state))return;
        const {selectionStart:start,selectionEnd:end,value}=field;
        const listItem=!state.prefix&&value.match(/^([-*+]|\d+[.)]) (.*)$/);
        if(listItem&&event.key==='Enter'&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&!event.metaKey){
            event.preventDefault();
            if(!listItem[2]){
                field.value='';
                block.kind='paragraph';
                field.oninput();
            }else{
                const marker=listItem[1].replace(/^\d+/,n=>String(Number(n)+1))+' ';
                const split=Math.max(start,listItem[1].length+1);
                field.value=value.slice(0,split);
                field.oninput();
                addAfter(block,{source:marker+value.slice(Math.max(end,split))},newline);
                placeCaret(active.field,marker.length);
            }
            return;
        }
        if(block.kind!=='paragraph'&&block.kind!=='heading')return;
        const before=value.slice(0,start);
        const trigger=start===end&&end===value.length;
        const hashes=trigger&&event.key===' '&&before.match(/^(#{1,6})$/);
        const slash=trigger&&['Tab','Enter',' '].includes(event.key)&&before.match(/^\/h([1-6])$/i);
        if(hashes||slash){
            event.preventDefault();
            const marks=hashes?hashes[1]:'#'.repeat(Number(slash[1]));
            state.prefix=marks+' ';
            block.kind='heading';
            field.dataset.heading=marks.length;
            field.value='';
            field.oninput();
            return;
        }
        if(trigger&&['Tab','Enter',' '].includes(event.key)&&/^\/table$/i.test(value)){
            event.preventDefault();
            field.value='';
            field.oninput();
            insertTable();
            return;
        }
        if(event.key==='Enter'&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey){
            event.preventDefault();
            const after=value.slice(end);
            field.value=before;
            field.oninput();
            addAfter(block,{source:markdownLine(after)});
        }else if(event.key==='Backspace'&&start===0&&end===0&&block.kind==='paragraph'){
            const index=parts.indexOf(block);
            const previous=parts.slice(0,index).reverse().find(part=>typeof part!=='string');
            if(block===pendingBlock&&!block.source&&previous){
                event.preventDefault();
                parts.splice(-2);
                pendingBlock=null;
                block.node.remove();
                focusBlock(previous,previous.node.querySelector('th,td'));
                commit();
                return;
            }
            if(previous?.kind!=='paragraph')return;
            event.preventDefault();
            const caret=previous.source.replace(/\r\n?|\n/g,'\n').length;
            previous.source+=block.source;
            if(block===pendingBlock)pendingBlock=null;
            parts.splice(parts.indexOf(previous)+1,index-parts.indexOf(previous));
            block.node.remove();
            focusBlock(previous,null,caret);
            commit();
        }
    }

    function insertTable(){
        if(plain)return;
        const source=label('| 제목 1 | 제목 2 |','| Heading 1 | Heading 2 |')+newline+'| --- | --- |'+newline+'|  |  |';
        const table={source};
        const position=active||last;
        const block=position?.block||parts.filter(part=>typeof part!=='string').at(-1);
        if(!block.source.trim()){
            if(active?.block===block)active.field.blur();
            block.source=source;
            renderBlock(block);
            commit();
            focusBlock(block,block.node.querySelector('th'),0);
            return;
        }
        if(position&&!position.cell&&block.kind==='paragraph'){
            const {field}=position,tail=field.value.slice(field.selectionEnd);
            if(tail){
                block.source=markdownLine(field.value.slice(0,field.selectionEnd));
                const index=parts.indexOf(block);
                const continuation={source:markdownLine(tail)};
                parts.splice(index+1,0,newline+newline,continuation);
                const before=parts.slice(index+3).find(part=>typeof part!=='string')?.node;
                attachBlock(continuation,before||null);
                if(active?.block===block)active.field.blur();else renderBlock(block);
            }
        }
        addAfter(block,table);
    }

    function location(includeLast=false){
        const state=includeLast?(active||last):active;
        if(!includeLast&&document.activeElement!==state?.field)return null;
        if(!state||!article.contains(state.block.node))return null;
        const {block,cell,field}=state;
        if(block===pendingBlock&&!block.source)return {append:true};
        return {index:[...article.children].indexOf(block.node),start:field.selectionStart,end:field.selectionEnd,
            cellIndex:cell?[...block.node.querySelectorAll('th,td')].indexOf(cell):-1};
    }

    function restoreFocus(position){
        if(!position)return;
        if(position.append){appendBlock();return;}
        const blocks=parts.filter(part=>typeof part!=='string');
        const block=blocks[Math.min(position.index,blocks.length-1)];
        if(!block)return;
        const cells=block.kind==='table'?block.node.querySelectorAll('th,td'):[];
        const cell=cells.length?cells[Math.max(0,Math.min(position.cellIndex,cells.length-1))]:null;
        focusBlock(block,cell,position.start,position.end);
    }

    if(plain){
        const block=parts[0];
        block.node=document.createElement('div');
        block.node.className='inline-block';
        article.append(block.node);
    }else{
        for(const block of parts)if(typeof block!=='string')attachBlock(block);
        append.hidden=!parts.findLast(part=>typeof part!=='string')?.source;
        append.onclick=appendBlock;
        article.append(append);
    }
    article.onclick=event=>{if(!event.target.closest('a'))event.stopPropagation();};
    return {
        insertTable,location,restoreFocus,
        isComposing:()=>composing,
        hasOpenMenu:()=>!!palette,
        focusFirst:()=>restoreFocus({index:0,cellIndex:0,start:0,end:0}),
        showPlainText:()=>focusBlock(parts[0],null,null,null,false)
    };
}
