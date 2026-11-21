# Development status — 2026-11-18

## Design and implementation

1. **Editing and saving — implemented, locally tested.** Drafts are keyed by absolute path. A textarea edits source alongside the existing Markdown renderer. Ctrl+S submits text plus the revision hash. The server permits only previously opened text documents, checks the revision, preserves UTF-8/UTF-16 encoding and BOM, writes a temporary file beside the original, and atomically replaces it. The previous file is retained as `.easyviewer.bak`. Closing a dirty tab or window prompts; saving and external-change conflicts preserve the draft. Editing is limited to 8 MB. Unsupported encodings are refused rather than silently converted. A write by another process racing the final revision check cannot be excluded completely; the replaced bytes remain in the backup.
2. **Desktop window.** Edge opens the viewer directly in app mode. A WinForms host previously caused some launches to display a solid gray client area. Edge draws the document directly. The click-through caption is a child of the Edge window. Windows moves it with its parent during resizing. Both theme settings paths notify the caption when the new preference is saved. Edge handles the window controls and dragging.
3. **Existing-window tabs — implemented, locally tested.** An executable-specific named mutex selects one primary process. A per-user endpoint file stores the random-token loopback URL. Later launches send a validated file path to that process; its UI opens a new tab. Different executable installations remain independent.
4. **Tests and CI — implemented.** `scripts/test.ps1` builds the development viewer, runs document-store and renderer regression tests, and launches a separate headless Edge profile for integration tests. The Windows workflow uses built-in runner tools and Git, with no downloaded actions or packages. Remote CI has not run because these changes have not been pushed.
5. **Process lifecycle.** The server monitors the launched Edge window. If the window cannot be identified, the heartbeat timeout handles cleanup.
6. **Store-only distribution — implemented, Store deployment validation pending.** Settings shows the installed package version (or the manifest-derived executable version for local builds) and a button opening the app’s Store product page. Native Store launch falls back to its HTTPS product page on a Windows launch failure. No update query or custom installer runs. The default build produces only a development viewer; build-msix.ps1 produces the Store submission package. Legacy src/installer files remain as historical source and are excluded from the Store package. Actual Store installation, upgrade, uninstall and packaged-runtime version validation remain pending.
7. **Detach tabs — implemented, interaction validation pending.** Dragging a tab vertically more than 90 screen pixels without a successful drop, or using Settings → Separate window, launches a separate process. Dirty tabs must be saved first. The source tab closes only after the new window sends its first heartbeat. Failed readiness retains the source. Native cross-monitor drag and close behavior still needs interactive validation.
8. **Settings — implemented.** Added a grouped Workspace section for external editors, default apps, separate windows, and Discord feedback, with a scrollable settings dialog. Existing appearance, language, search and editor preferences remain available.
9. **Markdown/LaTeX — implemented incrementally, locally tested.** Added Setext headings and `\underline`, `\overset`, `\underset`. Regression tests cover escaping, unsafe links, matrices and unsupported-command fallback. This remains a subset of Markdown/LaTeX.
10. **Default app settings — implemented.** Opens the Windows Default apps page through the fixed `ms-settings:defaultapps` URI. Users choose `.md` and `.txt`; the app does not force a default association. The real Settings interaction has not been exercised in an isolated desktop.
11. **PDF drop — implemented.** Dropped PDFs open in an in-app modal using object URLs and Edge's PDF viewer. Closing releases the object URL. PDF files can also be selected from the native Open dialog or folder list. Integration tests confirm the dropped-file dialog/iframe path; PDF rendering/printing is delegated to Edge and needs manual validation with representative files.
12. **Discord — partly complete.** Settings accepts a validated HTTPS Discord invite, persists it in the app settings file and opens it through a feedback button. A server/channel has not been created: no connected Discord management tool or target server/invite was available. No placeholder invite is presented as a real channel.

## Validation and scope

- Document-store, renderer and browser integration checks passed locally. Store settings tests additionally cover version consistency, English/Korean text, the POST action, simulated Store/web launch responses, failure recovery and origin protection. Real Store launch and installed-package behavior were not exercised by headless tests.
- The viewer compiles with the existing .NET Framework compiler. The MSIX builds and passes package file, manifest, image and block-hash verification.
- PowerShell scripts parse successfully. `git diff --check` passes.
- Integration tests use temporary documents/settings and a dedicated headless Edge profile. They do not install the application or modify production documents.
- No external open-source component, package, skill or plugin was downloaded, installed or imported for this implementation.
- Existing untracked Store packaging files were retained; their asset lists were extended for the new JS/CSS files. A new Store release has not been submitted.
- No commit, push, install, certificate issuance, Discord channel creation or Store publication was performed.

## Commands

Build and validate: `powershell -NoProfile -File scripts/test.ps1` (Node with built-in WebSocket support, Windows, Edge and .NET Framework required).

Store package: `powershell -NoProfile -File scripts/build-msix.ps1`. Validate it with `python tests/verify_msix.py <package.msix>`. Microsoft signs the published Store package; the local unsigned output is for submission, not public sideloading.

## Toolbar refresh (2026-11-18)

Tabs and toolbar controls now share a 32px height and 10px corner radius. Open document fills the available sidebar space. The teal Edit split button follows Print; its arrow lists detected external editors and offers the existing chooser. Menu keyboard navigation, escaping, outside-click dismissal, launch payloads and 736/900/1050px layouts are covered by the browser integration test. The tutorial and EN/KO user guides match the new placement.

The title strip follows the top edge of the browser renderer. It hides for fullscreen and system high contrast. The desktop startup script is embedded at build time and served inline on the first page request.

## Startup (2026-11-19)

Startup loads the saved display settings directly. External editors are discovered when the user opens Settings or the editor menu. The requested document is available before the sidebar enumerates its folder. Fresh Edge profiles are seeded once and existing profile preferences are left to Edge.

The launcher monitors the Edge app window by its temporary launch title. Edge is restarted at most once if its profile is in use and the viewer page has not connected.

## TXT display and interface motion (2026-11-19)

Reading mode, dirty drafts and editor previews render TXT literally by extension. Markdown continues to support equations, pipe tables, aligned columns and table insertion. Edge integration checks literal display after opening, editing, saving and external refresh.

Tabs, document and editor entry, menus and dialogs use short animations. The sidebar transitions when opened or collapsed and follows the pointer immediately while being resized. Animations are disabled for printing and when reduced motion is enabled.
