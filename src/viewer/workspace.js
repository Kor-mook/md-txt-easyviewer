'use strict';
Object.assign(englishFallback,{"reading_mode": "Reading mode", "external_editor_menu": "Open with external editor", "default_editor_badge": "Default", "choose_another_editor": "Choose another editor\u2026"});
Object.assign(englishFallback,{"app_info": "About this app", "current_version": "Current version", "store_updates": "Check for updates in Microsoft Store", "store_update_note": "Opens this app’s Store page. Check available updates there.", "development_build": "Development build", "version_unavailable": "Unavailable", "store_web": "Open Store website", "store_web_opened": "Opened the Store website. Continue in Microsoft Store to check for updates.", "store_opened": "Opened Microsoft Store. Check for updates on the app page.", "store_open_error": "Could not open Microsoft Store. Use the website link below."});
// Drafts belong to absolute paths, independent of the currently browsed folder.
Object.assign(englishFallback,{"build_label": "Build", "update_required": "Update needed", "new_update": "An update is available", "add_editor": "Add", "remove_editor": "Remove", "manage_editors": "Manage external editors", "editor_select": "External editors", "external_editor_menu": "External editors", "default_apps": "Windows default apps", "separate_window": "Open in separate window", "feedback_invite": "Discord feedback invite link", "store_open_failed": "Could not open the Store page."});
Object.assign(englishFallback,{outline_title:'Contents',print_share:'Print and share',share_copy_prompt:'Windows sharing is unavailable. Copy the file so you can paste it into an email or chat?',share_file:'Share file…',document_actions:'Document actions',share_save_first:'Save your changes before sharing the file.',share_error:'Could not open file sharing.'});
const drafts=new Map();
// Files dropped from Explorer have no path on disk. They live in memory as read-only tabs named "dropped:/<name>".
const DROP_PREFIX='dropped:/',droppedDocs=new Map();
function isDropPath(path){return typeof path==='string'&&path.startsWith(DROP_PREFIX);}
const label=(ko,en)=>selectedLanguage==='ko'?ko:en;
const keyOf=path=>path.replace(/\\/g,'/').toLowerCase();
const dirty=d=>d && d.text!==d.base;
const draftFor=path=>drafts.get(keyOf(path));
async function workspaceRequest(route,data){
    const response=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result=await response.json();
    if(!response.ok){
        const error=new Error(result.error||label('요청을 처리하지 못했습니다.','Request failed.'));
        error.status=response.status;
        throw error;
    }
    return result;
}

function markDrafts(){
    for(const tab of $('tabs').children){
        const button=tab.firstElementChild,draft=draftFor(button.title);
        button.textContent=(dirty(draft)?'● ':'')+button.title.split('/').pop();
    }
}
function draftStatus(draft,message){
    const status=$('draftStatus');
    if(status){
        status.textContent=message||(draft.external
            ?label('외부에서 파일이 변경됐습니다. 편집 내용은 유지됩니다.','The file changed on disk. Your edits are still here.')
            :dirty(draft)?label('저장하지 않은 변경','Unsaved changes'):label('저장됨','Saved'));
        status.hidden=!message&&!dirty(draft)&&!draft.external;
        $('saveInline').hidden=!dirty(draft);
        $('reloadInline').hidden=!draft.external;
    }
    markDrafts();
}

function showDraft(path,draft,{focus=false,location=null}={}){
    const article=$('main').querySelector('.document > article');
    if(!article)return;
    $('inlineEditTools')?.remove();
    article.onclick=null;
    article.classList.remove('inline-document','inline-txt');
    article.replaceChildren();
    draft.editor=null;
    if(draft.readOnly){
        article.innerHTML=renderDocumentContent(path,draft.text);
    }else{
        draft.editor=mountInlineEditor(article,path,draft,text=>{
            draft.text=text;
            draftStatus(draft);
        });
    }
    updateReadingButton(draft);
    const tools=document.createElement('div');
    tools.id='inlineEditTools';
    tools.className='inline-edit-tools';
    function control(text,action){
        const button=document.createElement('button');
        button.type='button';
        button.textContent=text;
        button.onclick=action;
        tools.append(button);
        return button;
    }
    control(label('저장','Save'),()=>saveDraft(path,draft)).id='saveInline';
    if(!draft.readOnly&&!isPlainText(path)){
        const table=control(label('표 삽입','Insert table'),()=>draft.editor.insertTable());
        table.id='insertTable';
    }
    const reload=control(label('파일에서 다시 읽기','Reload from disk'),()=>reloadDraft(path,draft));
    reload.id='reloadInline';
    const status=document.createElement('span');
    status.id='draftStatus';
    status.setAttribute('role','status');
    tools.append(status);
    article.parentElement.querySelector('.path').append(tools);
    draftStatus(draft);
    if(!draft.editor)return;
    if(location)draft.editor.restoreFocus(location);
    else if(focus)draft.editor.focusFirst();
    else if(isPlainText(path))draft.editor.showPlainText();
}

function acceptSnapshot(draft,snapshot){
    draft.base=draft.text=snapshot.text;
    draft.revision=snapshot.revision;
    draft.external=false;
}

async function reloadDraft(path,draft){
    if(draft.saving||draft.reloading)return;
    if(dirty(draft)&&!confirm(label('작성 중인 변경을 지우고 파일에서 다시 읽을까요?','Discard the current edits and reload from disk?')))return;
    const priorText=draft.text;
    draft.reloading=true;
    try{
        const snapshot=await workspaceRequest('document-read',{path});
        if(draft.text!==priorText)return;
        acceptSnapshot(draft,snapshot);
        if(keyOf(activeDocument)===keyOf(path))showDraft(path,draft,{focus:true});
    }catch(error){if(keyOf(activeDocument)===keyOf(path))draftStatus(draft,error.message);}
    finally{draft.reloading=false;}
}

async function saveDraft(path,draft){
    if(draft.saving||draft.reloading||!dirty(draft))return;
    draft.saving=true;
    try{
        const snapshot=await workspaceRequest('document-save',{path,revision:draft.revision,text:draft.text});
        draft.base=snapshot.text;
        draft.revision=snapshot.revision;
        draft.external=false;
        if(keyOf(activeDocument)===keyOf(path))draftStatus(draft);
        else markDrafts();
    }catch(error){
        if(error.status===409)draft.external=true;
        if(keyOf(activeDocument)===keyOf(path))draftStatus(draft,error.status===409?undefined:error.message);
    }finally{draft.saving=false;}
}

function updateReadingButton(draft){
    const button=$('readingMode');
    button.disabled=!draft;
    button.setAttribute('aria-pressed',String(!!draft?.readOnly));
}

function toggleReadingMode(){
    const draft=draftFor(activeDocument);
    if(!draft)return;
    const scroll=$('main').scrollTop;
    if(!draft.readOnly)draft.caret=draft.editor?.location(true);
    draft.readOnly=!draft.readOnly;
    showDraft(activeDocument,draft,{location:draft.caret,focus:true});
    $('main').scrollTop=scroll;
}

let watchingDocument=false;
async function refreshOpenDocument(){
    if(watchingDocument||!desktopMode||!current||document.hidden||lastContent===null)return;
    const path=current,absolute=activeDocument,file=files.get(path),draft=draftFor(absolute);
    if(!file||draft?.saving||draft?.reloading)return;
    watchingDocument=true;
    try{
        if(!draft){
            const text=await file.text();
            if(path!==current||file!==files.get(path)||draftFor(absolute)||text===lastContent)return;
            const scroll=$('main').scrollTop;
            await openFile(path,false);
            if(path===current)$('main').scrollTop=scroll;
            return;
        }

        const oldRevision=draft.revision;
        const snapshot=await workspaceRequest('document-read',{path:absolute});
        if(path!==current||absolute!==activeDocument||draftFor(absolute)!==draft
            ||draft.revision!==oldRevision||draft.saving||draft.reloading)return;
        if(snapshot.revision===oldRevision){
            if(draft.external){draft.external=false;draftStatus(draft);}
            return;
        }
        if(draft.editor?.isComposing())return;
        if(dirty(draft)){
            draft.external=true;
            draftStatus(draft);
            return;
        }
        if(draft.editor?.hasOpenMenu())return;
        const location=draft.editor?.location();
        acceptSnapshot(draft,snapshot);
        const scroll=$('main').scrollTop;
        showDraft(absolute,draft,{location});
        $('main').scrollTop=scroll;
    }catch{
        // An editor may briefly keep the file locked while replacing it. Check again on the next tick.
    }finally{watchingDocument=false;}
}
setInterval(refreshOpenDocument,2000);
window.addEventListener('beforeprint',()=>{
    const editArticle=$('main').querySelector('article.inline-document');
    const draft=draftFor(activeDocument);
    if(!editArticle||!draft)return;
    editArticle.parentElement.querySelector('.inline-print')?.remove();
    const article=document.createElement('article');
    article.className='inline-print';
    article.innerHTML=renderDocumentContent(activeDocument,draft.text);
    editArticle.after(article);
});
window.addEventListener('afterprint',()=>$('main').querySelector('.inline-print')?.remove());
let openSequence=0;
const originalOpenFile=openFile;
openFile=async function(path,record=true,anchor='',newTab=false){
    const file=files.get(path);if(!file)return;
    const sequence=++openSequence;
    const previous=draftFor(activeDocument);
    const different=keyOf(absoluteDocument(path))!==keyOf(activeDocument);
    if(different&&previous){
        if(previous.editor)previous.caret=previous.editor.location(true);
        previous.editor=null;
    }
    updateReadingButton(null);
    // Keep a dirty current tab instead of replacing it when another file is opened.
    if(dirty(previous)&&different){tabsEnabled=true;newTab=true;}
    if(/\.pdf$/i.test(path)) {current=path;activeDocument=absoluteDocument(path);registerDocument(path,newTab);lastContent=null;drawTree();const frame=document.createElement('iframe');frame.className='pdf-frame';frame.title=path;frame.src=file.url||URL.createObjectURL(file);$('main').replaceChildren(frame);await fetch(file.url);return;}
    await originalOpenFile(path,record,anchor,newTab);
    if(sequence!==openSequence||current!==path)return;
    const article=$('main').querySelector('.document > article');
    if(!desktopMode||!article||!/\.(md|markdown|mdown|txt)$/i.test(path))return;
    const absolute=activeDocument;
    const key=keyOf(absolute);
    let draft=drafts.get(key);
    if(!draft){
        try{
            const snapshot=await workspaceRequest('document-read',{path:absolute});
            if(sequence!==openSequence||absolute!==activeDocument||!article.isConnected)return;
            draft={base:snapshot.text,text:snapshot.text,revision:snapshot.revision,readOnly:false};
            drafts.set(key,draft);
        }catch(error){
            if(sequence!==openSequence||!article.isConnected)return;
            const note=document.createElement('p');
            note.setAttribute('role','status');
            note.textContent=label('읽기 전용 · ','Read only · ')+error.message;
            article.before(note);
            return;
        }
    }
    for(const stored of drafts.keys()){
        if(stored!==key&&!dirty(drafts.get(stored))&&!drafts.get(stored).saving&&!openTabs.some(tab=>keyOf(tab)===stored))drafts.delete(stored);
    }
    const canFocus=!anchor&&!document.querySelector('dialog[open],#tutorialLayer:not([hidden])')
        &&!document.activeElement.matches('input,select');
    showDraft(absolute,draft,{location:canFocus?draft.caret:null,focus:canFocus});
    if(anchor)document.getElementById(anchor)?.scrollIntoView();
    markDrafts();
};
const originalUpdateNavigation=updateNavigation;
updateNavigation=function(){originalUpdateNavigation();updateReadingButton(draftFor(activeDocument));markDrafts();for(const tab of $('tabs').children){const path=tab.firstElementChild.title,close=tab.lastElementChild,action=close.onclick;close.onclick=()=>{const d=draftFor(path);if(d&&d.saving){alert(label('저장이 끝날 때까지 기다려 주세요.','Wait for saving to finish.'));return;}if(dirty(d)&&!confirm(label('저장하지 않은 변경을 버리고 탭을 닫을까요?','Discard unsaved changes and close this tab?')))return;drafts.delete(keyOf(path));action();};tab.draggable=true;let startY=0;tab.addEventListener('dragstart',e=>{startY=e.screenY;e.dataTransfer.setData('text/plain',path);});tab.addEventListener('dragend',e=>{if(e.dataTransfer.dropEffect==='none'&&Math.abs(e.screenY-startY)>90)detachDocument(path);});}};
async function detachDocument(path){if(isDropPath(path)){showToast(label('끌어 놓은 파일은 별도 창으로 열 수 없어요.','Dropped files cannot be opened in a separate window.'));return;}const d=draftFor(path);if(dirty(d)||d?.saving){alert(label('창을 분리하기 전에 변경 내용을 저장하세요.','Save your changes before detaching.'));return;}try{const r=await fetch('detach',{method:'POST',body:path});if(!r.ok)throw Error();if(dirty(draftFor(path))||draftFor(path)?.saving)return;const tab=[...$('tabs').children].find(tab=>tab.firstElementChild.title===path);if(tab)tab.lastElementChild.click();}catch{alert(label('별도 창을 열지 못했습니다.','Could not open a separate window.'));}}
window.addEventListener('beforeunload',e=>{if([...drafts.values()].some(d=>dirty(d)||d.saving)){e.preventDefault();e.returnValue='';}});
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();const d=draftFor(activeDocument);if(d)saveDraft(activeDocument,d);}},true);
const documentActions=document.createElement('div');documentActions.className='document-actions';
const readingButton=document.createElement('button');
readingButton.id='readingMode';
readingButton.type='button';
readingButton.dataset.i18n='reading_mode';
readingButton.setAttribute('aria-pressed','false');
readingButton.disabled=true;
readingButton.onclick=toggleReadingMode;
const editorToggle=document.createElement('button');editorToggle.id='editorToggle';editorToggle.type='button';editorToggle.setAttribute('aria-haspopup','menu');editorToggle.setAttribute('aria-expanded','false');editorToggle.setAttribute('aria-controls','externalEditorMenu');
editorToggle.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6m0-6-10 10M10 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4"/></svg>';
documentActions.append(readingButton,editorToggle);document.querySelector('.zoom-group').after(documentActions);
const editorMenu=document.createElement('div');editorMenu.id='externalEditorMenu';editorMenu.className='external-editor-menu';editorMenu.role='menu';editorMenu.hidden=true;document.body.append(editorMenu);
let editorMenuSequence=0;
function positionEditorMenu(){const rect=editorToggle.getBoundingClientRect();editorMenu.style.top=Math.min(rect.bottom+8,Math.max(8,innerHeight-editorMenu.offsetHeight-8))+'px';editorMenu.style.left=Math.max(8,Math.min(rect.right-editorMenu.offsetWidth,innerWidth-editorMenu.offsetWidth-8))+'px';}
function closeEditorMenu(focus=false){editorMenuSequence++;editorMenu.hidden=true;editorToggle.setAttribute('aria-expanded','false');if(focus)editorToggle.focus();}
async function openEditorMenu(){
 if(!current){alert(t('no_document'));return;}
 const sequence=++editorMenuSequence;editorMenu.replaceChildren();editorMenu.hidden=false;editorToggle.setAttribute('aria-expanded','true');
 const heading=text=>{const el=document.createElement('div');el.className='editor-menu-heading';el.textContent=text;editorMenu.append(el);};
 const action=(text,run)=>{const button=document.createElement('button');button.type='button';button.role='menuitem';button.textContent=text;button.onclick=()=>{closeEditorMenu(true);return run();};editorMenu.append(button);return button;};
 heading(t('print_share'));
 const print=action(t('print'),()=>window.print());
 print.id='printDocument';print.title=t('print_title');
 const share=action(t('share_file'),shareCurrentFile);
 share.id='shareDocument';
 if(isDropPath(activeDocument)){
    // No file on disk: only printing makes sense.
    share.disabled=true;
    const note=document.createElement('div');
    note.className='editor-menu-note';
    note.textContent=label('끌어 놓은 파일은 공유하거나 외부 편집기로 열 수 없어요. 편집하려면 문서 열기로 여세요.','Dropped files cannot be shared or opened in an external editor. Use Open document to edit.');
    editorMenu.append(note);
    positionEditorMenu();print.focus();
    return;
 }
 heading(t('external_editor_menu'));
 positionEditorMenu();print.focus();
 try{
    const data=await editorList();
    if(sequence!==editorMenuSequence)return;
    for(const item of data.items){
        const text=item.name;
        const button=action(text,async()=>{try{await launchEditor(item.path);}catch(error){alert(t(error.messageKey||'editor_open_error'));}});
        button.title=item.path;
    }
 }catch{if(sequence!==editorMenuSequence)return;}
 const choose=action(t('manage_editors'),async()=>{await showEditors();$('editorSelect').focus();});
 choose.className='editor-menu-choose';positionEditorMenu();
}
async function shareCurrentFile(){
 const path=activeDocument;
 if(isDropPath(path)){showToast(label('끌어 놓은 파일은 공유할 수 없어요. 편집하려면 문서 열기로 여세요.','Dropped files cannot be shared. Use Open document to open the file itself.'));return;}
 const draft=draftFor(path);
 if(dirty(draft)||draft?.saving){alert(t('share_save_first'));return;}
 try{
    if(desktopMode){
        const response=await fetch('share-file',{method:'POST',body:path});
        if(response.status===404)throw Error();
        if(!response.ok || !(await response.json()).opened){
            if(!confirm(t('share_copy_prompt')))return;
            const copy=await fetch('copy-file',{method:'POST',body:path});
            if(!copy.ok)throw Error();
        }
    }else{
        const data={files:[files.get(current)]};
        if(!navigator.canShare?.(data))throw Error();
        await navigator.share(data);
    }
 }catch(error){if(error.name!=='AbortError')alert(t('share_error'));}
}
editorToggle.onclick=()=>editorMenu.hidden?openEditorMenu():closeEditorMenu(true);
editorToggle.onkeydown=e=>{if(e.key==='ArrowDown'){e.preventDefault();openEditorMenu();}};
editorMenu.onkeydown=e=>{const buttons=[...editorMenu.querySelectorAll('button:not(:disabled)')],index=buttons.indexOf(document.activeElement);if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeEditorMenu(true);}else if(e.key==='Tab'){closeEditorMenu();}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;buttons[next]?.focus();}};
document.addEventListener('pointerdown',e=>{if(!editorMenu.hidden&&!editorMenu.contains(e.target)&&!editorToggle.contains(e.target))closeEditorMenu();});
window.addEventListener('resize',()=>closeEditorMenu());window.addEventListener('blur',()=>closeEditorMenu());
const toolbarLocalize=localizeUI;
let toolbarLanguage=selectedLanguage;
localizeUI=function(){
    toolbarLocalize();
    editorToggle.title=t('document_actions');
    editorToggle.setAttribute('aria-label',editorToggle.title);
    editorMenu.setAttribute('aria-label',editorToggle.title);
    if(toolbarLanguage!==selectedLanguage){
        toolbarLanguage=selectedLanguage;
        const draft=draftFor(activeDocument);
        if(isDropPath(activeDocument))showDropped(activeDocument,{keepScroll:true});
        else if(draft&&$('inlineEditTools')){
            const scroll=$('main').scrollTop;
            showDraft(activeDocument,draft,{location:draft.editor?.location()});
            $('main').scrollTop=scroll;
        }
    }
};
localizeUI();
async function refreshAppInfo(){
    try {
        const response=await fetch('app-info');
        if(!response.ok)throw Error();
        const info=await response.json();
        $('appVersion').textContent=info.version;
        $('updateRequired').hidden=!info.updateAvailable;
        return info;
    } catch {$('appVersion').textContent=t('version_unavailable');}
}
async function checkStartupUpdate(){
    const info=await refreshAppInfo();
    if(!info)return;
    try {
        if(document.hidden)await new Promise(resolve=>{
            function visible(){if(!document.hidden){document.removeEventListener('visibilitychange',visible);resolve();}}
            document.addEventListener('visibilitychange',visible);
        });
        const response=await fetch('update-notice',{method:'POST'});
        if(!response.ok)return;
        const status=await response.json();
        $('updateRequired').hidden=!status.available;
        if(status.notify){
            $('updateToast').hidden=false;
            setTimeout(()=>{$('updateToast').hidden=true;},8000);
        }
    } catch { /* Offline or closing. Keep the build number visible. */ }
}
async function openStoreUpdate(){
    try {
        const response=await fetch('store-updates',{method:'POST'});
        if(!response.ok)throw Error();
        $('updateToast').hidden=true;
    } catch {alert(t('store_open_failed'));}
}
$('updateToast').onclick=openStoreUpdate;
$('updateRequired').onclick=openStoreUpdate;
$('defaultApps').onclick=async()=>{try{const r=await fetch('default-apps',{method:'POST'});if(!r.ok)throw Error();}catch{alert(label('Windows 설정을 열지 못했습니다.','Could not open Windows settings.'));}};
$('detachTab').onclick=()=>activeDocument&&detachDocument(activeDocument);
fetch('feedback').then(r=>r.json()).then(data=>{$('discordInvite').value=data.url||'';}).catch(()=>{});
$('discordLink').onclick=async()=>{try{const url=new URL($('discordInvite').value);if(url.protocol!=='https:'||!['discord.gg','discord.com'].includes(url.hostname)||url.username||url.password||url.port||(url.hostname==='discord.com'&&!url.pathname.startsWith('/invite/')))throw Error();const response=await fetch('feedback',{method:'POST',body:url.href});if(!response.ok)throw Error();const link=document.createElement('a');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';link.click();}catch{alert(label('유효한 Discord 초대 링크를 입력하세요.','Enter a valid Discord invite URL.'));}};
$('enableTabs').addEventListener('change',()=>{if(!$('enableTabs').checked&&[...drafts.values()].some(d=>dirty(d)||d.saving)){$('enableTabs').checked=true;alert(label('탭을 끄기 전에 변경을 저장하세요.','Save changes before disabling tabs.'));}});
let inboxBusy=false;
async function pollWorkspace() {
    if (!desktopMode || inboxBusy) return;
    inboxBusy = true;
    try {
        const heartbeat = await fetch('heartbeat');
        if ((await heartbeat.json()).windowReady && document.title !== 'MD/TXT EasyViewer')
            document.title = 'MD/TXT EasyViewer';
        const incoming = await fetch('incoming');
        for (const path of await incoming.json()) {
            const response = await fetch('open-tab', {method: 'POST', body: path});
            if (response.ok) await loadManifest(await response.json(), true);
        }
    } catch {
        // The next poll can retry when the local viewer is available.
    } finally {
        inboxBusy = false;
    }
}
window.addEventListener('focus', pollWorkspace);
setInterval(pollWorkspace,1500);
// ---- Dropped files ---------------------------------------------------------
// Browsers hide the real path of a dropped file, so Markdown and TXT files are shown from their contents
// as read-only tabs that live only in memory. PDFs keep their dialog.
const dropDocumentPattern=/\.(md|markdown|mdown|txt)$/i,dropMaxBytes=8*1024*1024;
const dropHint=()=>label('편집하려면 문서 열기로 여세요','Use Open document to edit');

const dropToast=document.createElement('div');
dropToast.id='dropToast';
dropToast.setAttribute('popover','manual');
dropToast.setAttribute('role','status');
document.body.append(dropToast);
let dropToastTimer=0;
function showToast(message,duration=3000){
    clearTimeout(dropToastTimer);
    dropToast.textContent=message;
    if(!dropToast.matches(':popover-open'))dropToast.showPopover();
    dropToastTimer=setTimeout(()=>{if(dropToast.matches(':popover-open'))dropToast.hidePopover();},duration);
}

const dropOverlay=document.createElement('div');
dropOverlay.id='dropOverlay';
dropOverlay.hidden=true;
dropOverlay.setAttribute('aria-hidden','true');
dropOverlay.innerHTML='<div class="drop-overlay-box"><strong></strong><span>Markdown · TXT · PDF</span></div>';
document.querySelector('.workspace').append(dropOverlay);
let dropHideTimer=0,dropWatchdog=0;
function hasFiles(event){return !!event.dataTransfer&&[...(event.dataTransfer.types||[])].includes('Files');}
function showDropOverlay(){
    clearTimeout(dropHideTimer);
    clearTimeout(dropWatchdog);
    // dragover repeats while the pointer stays inside; silence means the drag ended somewhere we cannot see.
    dropWatchdog=setTimeout(hideDropOverlay,1500);
    if(!dropOverlay.hidden)return;
    dropOverlay.firstElementChild.firstElementChild.textContent=label('여기에 놓아 열기','Drop here to open');
    dropOverlay.style.setProperty('--drop-top',$('main').offsetTop+'px');
    dropOverlay.hidden=false;
    document.body.classList.add('file-dragging');
}
function hideDropOverlay(){
    clearTimeout(dropHideTimer);
    clearTimeout(dropWatchdog);
    dropOverlay.hidden=true;
    document.body.classList.remove('file-dragging');
}
// Only real files raise the overlay: dragging a tab (text/plain) must stay silent.
document.addEventListener('dragenter',e=>{if(!hasFiles(e))return;e.preventDefault();showDropOverlay();},true);
document.addEventListener('dragover',e=>{
    if(!hasFiles(e))return;
    e.preventDefault();
    try{e.dataTransfer.dropEffect='copy';}catch{}
    showDropOverlay();
},true);
document.addEventListener('dragleave',e=>{
    if(dropOverlay.hidden)return;
    // Moving between child elements reports the new element; leaving the window reports none.
    if(e.relatedTarget&&document.documentElement.contains(e.relatedTarget))return;
    clearTimeout(dropHideTimer);
    dropHideTimer=setTimeout(hideDropOverlay,100);
},true);
window.addEventListener('dragend',hideDropOverlay);
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideDropOverlay();});

function decodeDropped(buffer){
    const bytes=new Uint8Array(buffer);
    if(bytes[0]===0xFF&&bytes[1]===0xFE)return new TextDecoder('utf-16le').decode(bytes);
    if(bytes[0]===0xFE&&bytes[1]===0xFF)return new TextDecoder('utf-16be').decode(bytes);
    // UTF-8 (with or without BOM) is the default. Text that is not valid UTF-8 is most likely a legacy Korean file.
    try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch{
        try{return new TextDecoder('euc-kr').decode(bytes);}
        catch{return new TextDecoder('utf-8').decode(bytes);}
    }
}

function leaveActiveDocument(){
    openSequence++;
    const previous=draftFor(activeDocument);
    if(previous){
        if(previous.editor)previous.caret=previous.editor.location(true);
        previous.editor=null;
    }
    updateReadingButton(null);
}

function droppedShown(path){return [...$('main').querySelectorAll('.dropped-document')].some(page=>page.dataset.dropKey===keyOf(path));}
function showDropped(path,{newTab=false,keepScroll=false}={}){
    const key=keyOf(path),doc=droppedDocs.get(key);
    if(!doc)return false;
    leaveActiveDocument();
    const scroll=$('main').scrollTop;
    lastContent=null;
    forceOriginal=false;
    registerDocument(doc.path,newTab);
    if(keyOf(activeDocument)!==key)activeDocument=doc.path;
    // Relative links and images resolve against "current"; nothing is registered under a dropped path, so they stay unresolved.
    current=activeDocument;
    const page=document.createElement('div');
    page.className='document dropped-document'+(isPlainText(doc.path)?' text-document':'');
    page.dataset.dropKey=key;
    const bar=document.createElement('div');
    bar.className='path';
    const name=document.createElement('span');
    name.className='dropped-name';
    name.textContent=doc.name;
    const badge=document.createElement('span');
    badge.className='dropped-badge';
    badge.textContent=label('끌어 놓은 파일 · 읽기 전용','Dropped file · Read only');
    badge.title=dropHint();
    const hint=document.createElement('span');
    hint.className='dropped-hint';
    hint.textContent=dropHint();
    bar.append(name,badge,hint);
    const article=document.createElement('article');
    try{article.innerHTML=renderDocumentContent(doc.path,doc.text);}
    catch(error){article.textContent=t('read_error')+error.message;}
    page.append(bar,article);
    $('main').replaceChildren(page);
    $('main').scrollTop=keepScroll?scroll:0;
    drawTree();
    // A new tab may sit beyond the visible part of a crowded tab strip.
    $('tabs').querySelector('.tab.active')?.scrollIntoView({block:'nearest',inline:'nearest'});
    return true;
}

function openDroppedDocuments(items){
    if(!items.length)return;
    const previous=draftFor(activeDocument);
    // A tab with unsaved edits must survive: never replace it when tabs are off.
    if(dirty(previous)||previous?.saving)tabsEnabled=true;
    // Dropping the file that is already on screen again refreshes it in place.
    const reopening=droppedShown(DROP_PREFIX+items[0].name.replace(/[\\/]/g,'_'));
    leaveActiveDocument();
    let last='';
    for(const item of items){
        const safeName=item.name.replace(/[\\/]/g,'_'),path=DROP_PREFIX+safeName;
        droppedDocs.set(keyOf(path),{path,name:safeName,text:item.text,size:item.size});
        registerDocument(path,true);
        last=path;
    }
    // Several files open as several tabs; the last one is shown.
    showDropped(last,{keepScroll:items.length===1&&reopening});
}

function openDroppedPdf(file){
    const url=URL.createObjectURL(file),dialog=document.createElement('dialog');
    dialog.className='pdf-dialog';
    const title=document.createElement('strong');
    title.textContent=file.name;
    const close=document.createElement('button');
    close.textContent=label('닫기','Close');
    close.onclick=()=>dialog.close();
    const frame=document.createElement('iframe');
    frame.title=file.name;
    frame.src=url;
    dialog.append(title,close,frame);
    dialog.addEventListener('close',()=>{URL.revokeObjectURL(url);dialog.remove();});
    document.body.append(dialog);
    dialog.showModal();
}

async function handleDroppedFiles(list){
    const docs=[],pdfs=[],tooLarge=[];
    let skipped=0;
    for(const file of list){
        if(/\.pdf$/i.test(file.name))pdfs.push(file);
        else if(dropDocumentPattern.test(file.name)){
            if(file.size>dropMaxBytes)tooLarge.push(file.name);else docs.push(file);
        }else skipped++;
    }
    const unsupportedOnly=skipped>0&&!docs.length&&!pdfs.length&&!tooLarge.length;
    const opened=[];
    for(const file of docs){
        try{opened.push({name:file.name,size:file.size,text:decodeDropped(await file.arrayBuffer())});}
        catch{skipped++;}
    }
    openDroppedDocuments(opened);
    for(const file of pdfs)openDroppedPdf(file);
    const messages=[];
    if(tooLarge.length){
        const more=tooLarge.length-1;
        messages.push(label('8MB를 넘는 문서는 열 수 없어요: '+tooLarge[0]+(more?' 외 '+more+'개':''),
            'Documents over 8 MB cannot be opened: '+tooLarge[0]+(more?' and '+more+' more':'')));
    }
    if(unsupportedOnly)messages.push(label('Markdown, TXT, PDF 파일을 놓을 수 있어요','You can drop Markdown, TXT, or PDF files'));
    else if(skipped)messages.push(label(skipped+'개 파일은 열 수 없어 건너뛰었어요',skipped===1?'Skipped 1 file that cannot be opened':'Skipped '+skipped+' files that cannot be opened'));
    if(messages.length)showToast(messages.join(' · '));
}

document.addEventListener('drop',e=>{
    hideDropOverlay();
    const files=e.dataTransfer?[...e.dataTransfer.files]:[];
    if(!files.length)return;
    e.preventDefault();
    e.stopPropagation();
    if(!$('tutorialLayer').hidden)return;
    handleDroppedFiles(files).catch(()=>showToast(label('파일을 열지 못했어요.','Could not open the dropped files.')));
},true);

// Dropped tabs are not backed by the server: keep them out of open-tab and keep-document.
const dropAbsoluteDocument=absoluteDocument;
absoluteDocument=function(path){return isDropPath(path)?path:dropAbsoluteDocument(path);};
const dropRegisterDocument=registerDocument;
registerDocument=function(path,newTab=false){
    // Opening a file next to a dropped tab must not replace it: its content cannot be reopened from disk.
    if(isDropPath(activeDocument)&&!isDropPath(path))newTab=true;
    return dropRegisterDocument(path,newTab);
};
const dropGoDocument=goDocument;
goDocument=async function(path,fromHistory){
    if(!isDropPath(path))return dropGoDocument(path,fromHistory);
    if(!droppedDocs.has(keyOf(path))){
        showToast(label('닫은 파일은 다시 열 수 없어요. 파일을 다시 끌어 놓으세요.','This dropped file was closed. Drop it again to reopen it.'));
        return;
    }
    navSuppressed=fromHistory;
    try{showDropped(path);}
    finally{navSuppressed=false;}
};
function pruneDroppedDocs(){
    for(const key of [...droppedDocs.keys()]){
        if(desktopMode?openTabs.some(tab=>keyOf(tab)===key):keyOf(activeDocument)===key)continue;
        // Closing the tab frees the text, and back/forward can no longer point at it.
        droppedDocs.delete(key);
        const kept=nav.slice(0,navIndex+1).filter(item=>keyOf(item)!==key).length;
        nav=nav.filter(item=>keyOf(item)!==key);
        navIndex=nav.length?Math.max(0,kept-1):-1;
    }
}
const dropUpdateNavigation=updateNavigation;
updateNavigation=function(){
    dropUpdateNavigation();
    pruneDroppedDocs();
    for(const tab of $('tabs').children){
        const dropped=isDropPath(tab.firstElementChild.title);
        tab.classList.toggle('dropped-tab',dropped);
        if(dropped)tab.draggable=false;
    }
};
function installDropHooks(){
    if(typeof keepActiveDocument!=='function')return;
    const originalKeep=keepActiveDocument;
    keepActiveDocument=async function(){
        if(!isDropPath(activeDocument))return originalKeep();
        // loadManifest cleared "current" for the new folder; the dropped tab does not depend on the folder.
        if(!droppedDocs.has(keyOf(activeDocument))){
            activeDocument='';current='';
            $('main').innerHTML='<div class="welcome"><h1>'+esc(t('open_doc_heading'))+'</h1></div>';
            updateNavigation();
            return;
        }
        current=activeDocument;
        lastContent=null;
        if(droppedShown(activeDocument))return;
        showDropped(activeDocument);
    };
}
// desktop-startup.js is appended after this file, so its functions exist only once parsing has finished.
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installDropHooks);
else installDropHooks();
