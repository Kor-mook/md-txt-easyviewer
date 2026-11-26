# User guide

MD/TXT EasyViewer opens Markdown and text files on Windows. Microsoft Edge is required.

1. Launch the app to browse the desktop, or open an MD or TXT file with it. Its folder appears in the sidebar.
2. Select folders and files in the sidebar; select `..` to move to the parent folder. The search box finds Markdown, TXT and PDF files by name across the Windows Search index, and also looks through the current folder, Desktop, Documents, Downloads and folders you visited, so unindexed drives are covered. Several words must all appear in the name. Paste a folder or file path to open that location. Opening a result keeps the results so you can open more; the folder button next to a result shows its folder instead. Clear the search (×, Esc or deleting the text) to return to the folder you started from.
3. Use the sidebar button to collapse or expand it. Hover at the left edge for a temporary peek, or drag the sidebar border to change its width. The collapsed state is saved.
4. Use the **document menu** beside Reading mode to choose an external editor. Add or remove applications in Settings → External editors. Changes saved in the editor are checked approximately every two seconds while the document is visible.
5. Tabs are enabled by default for new users. A regular file click replaces the current tab; Ctrl-click or middle-click opens another tab. Opening a document already in a tab switches to it.
6. Use the top arrows or mouse side buttons to navigate document history. Over the sidebar, the mouse side buttons navigate folder history.
7. Use the zoom controls or Ctrl+mouse wheel to resize document text. Click the percentage to enter 70–200, then press Enter. Reset returns to 100%. Open the document menu for Print and Share file, or use Ctrl+P to print.
8. Settings contain language, dark mode, tabs, search, editor choices, and a replayable introduction. English is the default; Korean is also available.

The viewer supports a subset of Markdown and LaTeX-style math, including `$x^2$`, `$$...$$`, fractions, matrices, and aligned equations. Unsupported equations remain visible as source. Local documents are served to the Edge app window over a loopback HTTP connection.

## Built-in editing and additional tools

Markdown and TXT open ready to type. Toggle Reading mode to lock the current tab against typing. Toggle it again to resume with your unsaved changes. Ctrl+S saves. A dot marks unsaved tabs. Saving preserves supported UTF-8/UTF-16 encoding and line endings, and leaves the previous file as `.easyviewer.bak`. External saves are checked about every two seconds while the document is visible. If no local edits are pending, the open document refreshes. If there are unsaved edits, the app keeps them and shows a conflict with a Reload from disk option. Editing supports files up to 8 MB; unsupported encodings remain read-only.

Files opened while the primary app is running appear as tabs. Save before dragging a tab vertically out of its bar to detach it; Settings also provides Separate window. Drop Markdown or TXT files onto the window to read them in read-only tabs (Windows does not give the app their location, so use Open document to edit). Drop a PDF to open an in-app PDF dialog. Settings includes the Windows default-app page and a configurable Discord invite. No public Discord channel has been configured yet.

Install and update through [Microsoft Store](https://apps.microsoft.com/detail/9NH6VL2C69ZL); uninstall through Windows Apps settings. Close and save documents before updating or removing the app.

Settings shows the build number. When a newer Store release is available, click the one-time notification or the update link beside the build to open the Store page.

## TXT and Markdown files

TXT files display and edit their contents as plain text.

Click the text to edit it in place. In an empty Markdown block, type `/` and search for text, a heading, a list or a table. Click a result or use ↑/↓ and Enter. Esc cancels the search. You can also type `#` followed by Space for a heading. Click a table cell to edit its value and use Tab to move to the next cell. TXT files accept ordinary text, including literal slashes. Ctrl+S saves your changes.

In Markdown, Ctrl+V keeps supported formatting from the clipboard, including headings, lists, tables, links and inline colors. Ctrl+Shift+V pastes only the text once. In Settings, choose **Paste plain text by default in Markdown** to make this your default. TXT always uses plain text. Markdown stores styles such as font colors as inline HTML blocks. Double-click a displayed equation to edit its LaTeX.

Select text in Markdown to show the floating formatting menu. Choose a font, or enter a size in points and press Enter. **B** and *I* toggle bold and italic. After selecting text with the keyboard, Alt+F10 focuses the menu. Use `/` on an empty line for headings.

Click the highlighter to reuse its last color, or open its arrow for other colors. The pt list offers preset sizes. More (···) includes text color, strikethrough, links, clear formatting, and paragraph writing direction (automatic, left to right, right to left, or vertical).
To reuse the formatting you applied to one selection, select other text and press F4 or choose **Apply last formatting** at the top of More. The current window remembers the combination. Link destinations are excluded.

Equations support `$...$`, `$$...$$`, `\(...\)` and `\[...\]`, including multiline display equations. Use `$I_{E1}$` for subscripts. Supported TeX is rendered as MathML; unsupported or malformed equations remain visible as source. Raw HTML is shown as text, not executed.
