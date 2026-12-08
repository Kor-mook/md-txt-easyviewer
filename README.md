# MD/TXT EasyViewer

**English** | [한국어](README.ko.md) | [Changelog (한국어)](CHANGELOG.md)

**MD/TXT EasyViewer** is a clean, fast way to read Markdown and text files on Windows.

- **Open documents quickly** — browse a file and its surrounding folders.
- **See saved changes automatically** — updates from an external editor appear in the open document.
- **Read in tabs** — open multiple files and switch between them easily.
- **Rounded toolbar controls** — tabs and buttons share a 32px height. Documents open ready to type. The document menu beside Reading mode offers printing, file sharing and external editors.
- **Add languages** — extend the interface with your own JSON language files.
- **Plain TXT** — read and edit text files as written. Markdown files support formatted tables and equations.

## Feedback welcome

Every opinion helps: bugs, ideas, confusing screens, missing features, or simply what you liked. Feedback of any size is welcome, in Korean or English.

- **Report a bug or suggest an idea:** [open an issue](https://github.com/Kor-mook/md-txt-easyviewer/issues/new/choose). Each issue gets its own number, so you can follow its progress.
- **From inside the app:** use **Send feedback** in Settings. It reaches the developer directly, no GitHub account needed.

## Why this project?

Reading a Markdown or text file should not require navigating an editor interface. This project explores a lightweight reading experience with nearby files readily available and saved edits reflected in the viewer.

The title bar follows the toolbar’s light or dark theme and stays aligned with the document when the window is resized.

## Implementation and design

- **UI and file access:** A C# loopback HTTP server handles local files and Windows integration; an app window in Microsoft Edge renders the HTML/CSS/JavaScript interface. A new path token is generated for each server instance.
- **Navigation:** Separate document and folder histories let the mouse back and forward buttons behave according to the area under the pointer. Folder navigation preserves open tabs and the current document.
- **Live updates:** The visible document is checked approximately every two seconds and re-rendered when its content changes, retaining the scroll position.
- **Windows integration:** The installer registers the app as a file-opening option and creates a Start menu shortcut without changing existing defaults. The viewer detects common external editors.
- **Math rendering:** A built-in renderer converts a subset of LaTeX to MathML without an external math library. Unsupported expressions remain visible as source.

While working on distribution, I also got to experience packaging an app as MSIX and submitting it to the Microsoft Store for the first time.

## Validation

The viewer build was checked on Windows. Edge-based checks covered tab and folder navigation, sidebar state, live updates, common equations, and Markdown character handling. Installation file copying and app registration were checked in an isolated test location. Document-store, renderer and Edge integration tests now pass 39 local checks. A Windows CI workflow is included but has not run remotely.

## Install and update

[**Install from Microsoft Store**](https://apps.microsoft.com/detail/9NH6VL2C69ZL)

MD/TXT EasyViewer is distributed exclusively through Microsoft Store. Install and update through the Store; uninstall through Windows Apps settings. Windows and Microsoft Edge are required. Availability depends on Store certification and publication.

Open **Settings → About this app** to see the current version. **Check for updates in Microsoft Store** opens this app’s Store page, where you can check available updates. The button does not query the latest version or install updates itself.

Microsoft handles signing of the Store-distributed MSIX package. GitHub provides source code and development documentation, rather than a standalone EXE installer as the primary download.

## Languages

English and Korean are included. To contribute a translation, copy `src/viewer/locales/en.json` and translate `name` and `strings`. Missing strings fall back to English. Do not modify the Store installation directory. Loading user translations from a separate writable directory is not yet verified.

## Build

A Windows machine with the .NET Framework 4.x C# compiler is required. From the repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\build-msix.ps1
```

The Store submission MSIX is generated in `build/store/`. Run `scripts/build.ps1` for a local development viewer only. `src/store/AppxManifest.xml` is the version source for both the executable and package. `build/` is ignored by Git; no external packages are downloaded. See the [Store guide](src/store/README.md) for submission and validation steps.

## Project layout

```text
src/viewer/       Viewer source and language files
src/store/        Microsoft Store package manifest
assets/           Application icon
scripts/          Build script
USER_GUIDE.md     English user guide
사용법.txt         Korean user guide
```

## Limitations and next steps

Priority order is retained below. As of 2026-11-18, implementation and validation status are recorded in [DEVELOPMENT.md](DEVELOPMENT.md). A native custom window, Store installation/upgrade validation and actual Discord channel creation remain unfinished.

1. **[Implemented / locally tested] Built-in editing and saving:** Edit Markdown and TXT files inside the app and save with `Ctrl+S`. Include Markdown source editing and preview, unsaved-change indicators, confirmation when closing unsaved tabs or windows, and conflict handling for external file changes.
2. **[Native window pending] Clean custom window UI:** Integrate the title bar, document tabs, and window controls into a custom window UI, with support for moving, resizing, minimizing, maximizing, and closing the window.
3. **[Implemented / locally tested] Open files in the existing window:** Open Markdown files launched while the app is running as new tabs in the existing window.
4. **[Local tests pass / remote CI pending] Automated tests and CI:** Add automated tests and CI for core behavior, including editing, saving, external-change conflicts, and window/tab operations. Validate each feature alongside its implementation.
5. **[Cleanup improved] Process lifecycle:** Validate background shutdown and suspend/resume behavior. Microsoft Store handles distribution signing.
6. **[Version and Store link implemented] Store installation and updates:** Settings shows the current version and links to the Store for updates. Actual Store installation, upgrade and removal validation remains pending.
7. **[Implemented / interactive validation pending] Detach tabs into windows:** Allow tabs to be dragged out into separate windows.
8. **[Implemented] Settings layout:** Reorganize the Settings screen for a cleaner layout.
9. **[Incremental support tested] Markdown and LaTeX support:** Expand syntax support and address rendering errors.
10. **[Implemented / manual validation pending] Default app settings shortcut:** Add a shortcut in Settings to Windows default app settings for `.md` and `.txt` files.
11. **[Implemented / drop path tested] Drag and drop:** Drop PDF files to open them in the app, and Markdown or TXT files to read them in read-only tabs.
12. **[App link implemented / channel not created] Discord feedback channel:** Create a Discord channel for feedback and add a linking icon in Settings.

Windows-wide search only covers files indexed by Windows Search. Markdown and LaTeX support are currently incomplete; unsupported equations are displayed as source.

The application reads local files through a loopback HTTP server. See the [English user guide](USER_GUIDE.md) or [Korean user guide](사용법.txt) for more details.

## License

No license has been selected yet. Terms of use and distribution need to be determined before others can rely on permission to use or redistribute the software.
