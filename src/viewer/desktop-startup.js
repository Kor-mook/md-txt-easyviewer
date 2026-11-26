// Embedded in the desktop executable and served inline with the first page.
let manifestVersion = 0;

async function desktopResponse(route, options) {
    const response = await fetch(route, options);
    if (!response.ok) throw new Error('Request failed: ' + route);
    return response;
}

function registerDesktopFile(path, file) {
    const url = 'file/' + file.id;
    files.set(path, {type: file.type, url, text: async () => (await desktopResponse(url)).text()});
}

async function keepActiveDocument() {
    try {
        const response = await desktopResponse('keep-document', {method: 'POST', body: activeDocument});
        const path = documentPathFromRoot(root, activeDocument);
        registerDesktopFile(path, await response.json());
        const scroll = $('main').scrollTop;
        await openFile(path, false);
        $('main').scrollTop = scroll;
    } catch {
        current = '';
        $('main').innerHTML = '<div class="welcome error">' + esc(t('document_missing')) + '</div>';
    }
}

// afterList runs right after the folder list is drawn, before the initial document finishes opening.
async function loadManifest(data, newTab = false, fromFolderHistory = false, afterList = null) {
    ++manifestVersion;
    desktopMode = true;
    $('searchBox').hidden = false;
    // While a search is open the sidebar is not navigating folders, so opened results must not add folder history.
    if (!fromFolderHistory && !searchOrigin) recordFolder(data.root);
    maybeStartTutorial();
    desktopDirectories = data.directories || [];
    desktopCanUp = data.canUp;
    files.clear();
    root = data.root;
    current = '';
    history = [];
    for (const file of data.files) registerDesktopFile(file.path, file);
    $('folderName').textContent = root || t('no_folder');
    $('up').hidden = true;
    $('scanNote').hidden = !data.truncated;
    $('scanNote').textContent = 'Some folders are not shown. Open a closer folder.';
    drawTree();
    if (afterList) afterList();

    if (files.has(data.initial)) await openFile(data.initial, false, '', newTab);
    else if (activeDocument) await keepActiveDocument();
    else if (root) {
        $('main').innerHTML = '<div class="welcome"><h1>' + esc(t('browse_heading')) +
            '</h1><p>' + esc(t('browse_desc')) + '</p></div>';
    }
}

async function openStartupDocument() {
    try {
        const data = await (await desktopResponse('manifest')).json();
        const opened = loadManifest(data);
        const version = manifestVersion;
        await opened;
        if (!data.folderPending || !desktopMode || manifestVersion !== version) return;
        const listing = await (await desktopResponse('startup-folder')).json();
        if (!desktopMode || manifestVersion !== version || listing.root !== root) return;
        desktopDirectories = listing.directories;
        for (const file of listing.files) {
            if (!files.has(file.path)) registerDesktopFile(file.path, file);
        }
        drawTree();
    } catch {
        $('folderName').textContent = t('folder_error');
    }
}

async function navigateDesktop(route, body, errorKey) {
    try {
        const response = await desktopResponse(route, {method: 'POST', body});
        if (response.status !== 204) {
            const manifest = await response.json();
            // Choosing another folder or document by hand ends the search instead of returning to its start folder.
            if (searchOrigin) {
                resetSearchState();
                $('search').value = '';
            }
            await loadManifest(manifest);
        }
    } catch {
        alert(t(errorKey));
    }
}

function bindDesktopButton(id, action) {
    const button = $(id);
    button.onclick = async () => {
        button.disabled = true;
        try { await action(); }
        finally { button.disabled = false; }
    };
}

$('openFile').hidden = false;

bindDesktopButton('openFile', () => navigateDesktop('open', undefined, 'open_error'));
bindDesktopButton('up', () => navigateDesktop('up', current, 'parent_error'));
$('folderInput').addEventListener('change', () => {
    desktopMode = false;
    $('up').hidden = true;
    $('scanNote').hidden = true;
    $('searchBox').hidden = true;
    scheduleIndexSearch();
});
$('tree').addEventListener('click', event => {
    const parent = event.target.closest('[data-parent]');
    const folder = event.target.closest('[data-dir]');
    if (parent || folder) navigateDesktop(parent ? 'up' : 'browse', folder ? folder.dataset.dir : '', 'folder_error');
});
openStartupDocument();
checkStartupUpdate();
