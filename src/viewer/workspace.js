'use strict';
Object.assign(englishFallback,{"reading_mode": "Reading mode", "external_editor_menu": "Open with external editor", "default_editor_badge": "Default", "choose_another_editor": "Choose another editor\u2026"});
Object.assign(englishFallback,{"app_info": "About this app", "current_version": "Current version", "store_updates": "Check for updates in Microsoft Store", "store_update_note": "Opens this app’s Store page. Check available updates there.", "development_build": "Development build", "version_unavailable": "Unavailable", "store_web": "Open Store website", "store_web_opened": "Opened the Store website. Continue in Microsoft Store to check for updates.", "store_opened": "Opened Microsoft Store. Check for updates on the app page.", "store_open_error": "Could not open Microsoft Store. Use the website link below."});
// Drafts belong to absolute paths, independent of the currently browsed folder.
Object.assign(englishFallback,{"build_label": "Build", "update_required": "Update needed", "new_update": "An update is available", "add_editor": "Add", "remove_editor": "Remove", "manage_editors": "Manage external editors", "editor_select": "External editors", "external_editor_menu": "External editors", "default_apps": "Windows default apps", "separate_window": "Open in separate window", "feedback_invite": "Discord feedback invite link", "store_open_failed": "Could not open the Store page."});
Object.assign(englishFallback,{outline_title:'Contents',print_share:'Print and share',share_copy_prompt:'Windows sharing is unavailable. Copy the file so you can paste it into an email or chat?',share_file:'Share file…',document_actions:'Document actions',share_save_first:'Save your changes before sharing the file.',share_error:'Could not open file sharing.'});
const drafts=new Map();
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
async function detachDocument(path){const d=draftFor(path);if(dirty(d)||d?.saving){alert(label('창을 분리하기 전에 변경 내용을 저장하세요.','Save your changes before detaching.'));return;}try{const r=await fetch('detach',{method:'POST',body:path});if(!r.ok)throw Error();if(dirty(draftFor(path))||draftFor(path)?.saving)return;const tab=[...$('tabs').children].find(tab=>tab.firstElementChild.title===path);if(tab)tab.lastElementChild.click();}catch{alert(label('별도 창을 열지 못했습니다.','Could not open a separate window.'));}}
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
 action(t('share_file'),shareCurrentFile).id='shareDocument';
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
        if(draft&&$('inlineEditTools')){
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
document.addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('Files'))e.preventDefault();});
document.addEventListener('drop',e=>{const pdfs=[...e.dataTransfer.files].filter(f=>/\.pdf$/i.test(f.name));if(!e.dataTransfer.files.length)return;e.preventDefault();if(!pdfs.length){alert(label('PDF 파일을 끌어다 놓으세요.','Drop a PDF file.'));return;}for(const file of pdfs){const url=URL.createObjectURL(file),dialog=document.createElement('dialog');dialog.className='pdf-dialog';const title=document.createElement('strong');title.textContent=file.name;const close=document.createElement('button');close.textContent=label('닫기','Close');close.onclick=()=>dialog.close();const frame=document.createElement('iframe');frame.title=file.name;frame.src=url;dialog.append(title,close,frame);dialog.addEventListener('close',()=>{URL.revokeObjectURL(url);dialog.remove();});document.body.append(dialog);dialog.showModal();}});
