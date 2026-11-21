using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Data.OleDb;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Text.RegularExpressions;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Reflection;
using Microsoft.Win32;

[assembly: AssemblyTitle("MD/TXT EasyViewer")]
[assembly: AssemblyProduct("MD/TXT EasyViewer")]
[assembly: AssemblyDescription("Markdown and text document reader")]
// AssemblyFileVersion is generated from the Store manifest by scripts/build.ps1.

static partial class MarkdownViewer {
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct OpenAsInfo { [MarshalAs(UnmanagedType.LPWStr)] public string File; [MarshalAs(UnmanagedType.LPWStr)] public string Class; public uint Flags; }
    [DllImport("shell32.dll",CharSet=CharSet.Unicode)] static extern int SHOpenWithDialog(IntPtr parent, ref OpenAsInfo info);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd,StringBuilder text,int maxCount);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,IntPtr processId);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from,uint to,bool attach);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int command);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [StructLayout(LayoutKind.Sequential)] struct NativeMessage { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; public uint privateData; }
    [DllImport("user32.dll")] static extern bool PeekMessage(out NativeMessage message,IntPtr hwnd,uint min,uint max,uint flags);
    sealed class DialogOwner : IWin32Window { public IntPtr Handle { get; private set; } public DialogOwner(IntPtr handle) { Handle=handle; } }
    static IntPtr ViewerWindow() { var hwnd=GetForegroundWindow();var title=new StringBuilder(512);GetWindowText(hwnd,title,title.Capacity);return title.ToString().Contains("MD/TXT EasyViewer")?hwnd:IntPtr.Zero; }
    static void WithForegroundOwner(IntPtr owner,Action action) { NativeMessage unused;PeekMessage(out unused,IntPtr.Zero,0,0,0);uint current=GetCurrentThreadId(),target=owner==IntPtr.Zero?0:GetWindowThreadProcessId(owner,IntPtr.Zero);bool attached=target!=0&&target!=current&&AttachThreadInput(current,target,true);try{if(owner!=IntPtr.Zero)SetForegroundWindow(owner);action();}finally{if(attached)AttachThreadInput(current,target,false);} }
    static HashSet<IntPtr> OpenWithWindows() { var windows=new HashSet<IntPtr>();foreach(var process in Process.GetProcessesByName("OpenWith")){try{if(process.MainWindowHandle!=IntPtr.Zero)windows.Add(process.MainWindowHandle);}catch{}finally{process.Dispose();}}return windows; }
    static void FocusNewChooser(IntPtr owner,HashSet<IntPtr> before) { if(owner==IntPtr.Zero)return;var watcher=new Thread(()=>{for(int attempt=0;attempt<80;attempt++){Thread.Sleep(100);foreach(IntPtr hwnd in OpenWithWindows()){if(before.Contains(hwnd))continue;IntPtr foreground=GetForegroundWindow();if(foreground!=owner&&foreground!=hwnd)return;WithForegroundOwner(owner,()=>{if(IsIconic(hwnd))ShowWindow(hwnd,9);else ShowWindow(hwnd,5);SetForegroundWindow(hwnd);});return;}}});watcher.IsBackground=true;watcher.Start(); }
    static void StartEditor(string editor,string document) {string args="\""+document+"\"";try{Process.Start(new ProcessStartInfo(editor,args){UseShellExecute=false});}catch(System.ComponentModel.Win32Exception error){if(error.NativeErrorCode!=740)throw;Process.Start(new ProcessStartInfo(editor,args){UseShellExecute=true,WorkingDirectory=Path.GetDirectoryName(editor)});}}
    static string token, folder, initial;
    static readonly Lazy<string> viewerPage = new Lazy<string>(LoadViewerPage);
    static string LoadViewerPage() {
        string template = File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "index.html"), Encoding.UTF8);
        using (var script = typeof(MarkdownViewer).Assembly.GetManifestResourceStream("desktop-startup.js"))
        using (var reader = new StreamReader(script, Encoding.UTF8)) {
            return template.Replace("</head>", "<link rel=\"icon\" href=\"icon.ico\"></head>")
                .Replace("</body>", "<script>" + reader.ReadToEnd() + "</script></body>");
        }
    }
    static readonly object gate=new object();
    static readonly List<string> paths = new List<string>();
    static readonly List<object> entries = new List<object>();
    static readonly List<string> directories = new List<string>();
    static readonly Dictionary<string,string> editors = new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> visitedFolders = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> openedDocuments = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string,string> indexHits = new Dictionary<string,string>();
    static bool showTabs=true; static bool pastePlain=false; static volatile bool darkTheme; static string uiLanguage="en"; static int sidebarWidth=240; static bool tutorialDone=false; static bool sidebarCollapsed=false;
    static string SettingsPath { get { return Path.Combine(Environment.GetEnvironmentVariable("MDTX_TEST_HOME")??Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MarkdownViewer"),"settings.json"); } }
    static void SaveSettings(Dictionary<string,object> changes) {
        ChangeSettings(saved => { foreach(var item in changes)saved[item.Key]=item.Value; return true; });
    }
    static void ChangeSettings(Func<Dictionary<string,object>,bool> change) {
        Directory.CreateDirectory(Path.GetDirectoryName(SettingsPath));
        using(var mutex=new Mutex(false,@"Local\MarkdownReaderSettings")) {
            bool held=false;
            string temp=null;
            try {
                try {held=mutex.WaitOne(TimeSpan.FromSeconds(5));}
                catch(AbandonedMutexException) {held=true;}
                if(!held)throw new IOException("Saving settings timed out.");
                var saved=File.Exists(SettingsPath)?ReadSettings():new Dictionary<string,object>();
                if(!change(saved))return;
                temp=SettingsPath+"."+Guid.NewGuid().ToString("N")+".tmp";
                File.WriteAllText(temp,Json().Serialize(saved),new UTF8Encoding(false));
                if(File.Exists(SettingsPath))File.Replace(temp,SettingsPath,null);
                else File.Move(temp,SettingsPath);
                temp=null;
            } finally {
                try {if(temp!=null)File.Delete(temp);}
                finally {if(held)mutex.ReleaseMutex();}
            }
        }
    }
    static void EnsureInitialSettings() {if(File.Exists(SettingsPath))return;Directory.CreateDirectory(Path.GetDirectoryName(SettingsPath));using(var mutex=new Mutex(false,@"Local\MarkdownReaderSettings")){bool held=false;try{try{held=mutex.WaitOne(TimeSpan.FromSeconds(5));}catch(AbandonedMutexException){held=true;}if(!held)throw new IOException("Settings initialization timed out.");if(!File.Exists(SettingsPath)){using(var file=new FileStream(SettingsPath,FileMode.CreateNew,FileAccess.Write,FileShare.Read))using(var writer=new StreamWriter(file,new UTF8Encoding(false)))writer.Write("{\"tutorialDone\":false}");}}finally{if(held)mutex.ReleaseMutex();}}}
    static string LocaleDirectory { get { return Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"locales"); } }
    static bool TryLocale(string id,out string json,out string name) {json=null;name=null;if(String.IsNullOrEmpty(id)||!Regex.IsMatch(id,@"\A[a-zA-Z0-9_-]{1,40}\z"))return false;try{string path=Path.Combine(LocaleDirectory,id+".json");if(!File.Exists(path))return false;json=File.ReadAllText(path,Encoding.UTF8);var data=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(json);if(data==null||!data.ContainsKey("name")||!data.ContainsKey("strings")||!(data["name"] is string)||!(data["strings"] is Dictionary<string,object>))return false;name=(string)data["name"];return !String.IsNullOrWhiteSpace(name)&&name.Length<=100;}catch{return false;}}
    static string NativeText(string key,string fallback) {try{string json,name;if(TryLocale(uiLanguage,out json,out name)){var data=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(json);var strings=(Dictionary<string,object>)data["strings"];object value;if(strings.TryGetValue(key,out value)&&value is string)return (string)value;}}catch{}return fallback;}
    static string PrepareViewerProfile() {
        string profile=Path.Combine(Path.GetDirectoryName(SettingsPath),"EdgeProfile");
        string defaultDir=Path.Combine(profile,"Default");
        string preferences=Path.Combine(defaultDir,"Preferences");
        if(File.Exists(preferences))return profile;

        Directory.CreateDirectory(defaultDir);
        // Seed a new profile once. Rewriting an existing Edge profile competes with Chromium startup.
        string printState=Json().Serialize(new {version=2,isHeaderFooterEnabled=false});
        string defaults=Json().Serialize(new {
            printing=new {print_preview_sticky_settings=new {appState=printState}},
            edge_quick_search=new {show_mini_menu=false,PDF_show_mini_menu=false}
        });
        string temp=preferences+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {
            File.WriteAllText(temp,defaults,new UTF8Encoding(false));
            File.Move(temp,preferences);
        } catch(IOException) {
            if(!File.Exists(preferences))throw;
        } finally {
            if(File.Exists(temp))File.Delete(temp);
        }
        return profile;
    }
    static void RefreshSettings(bool loadTheme = false) { if(!File.Exists(SettingsPath))return;var saved=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(SettingsPath,Encoding.UTF8));if(saved==null)throw new IOException("Could not read settings.");tutorialDone=!saved.ContainsKey("tutorialDone")||Convert.ToBoolean(saved["tutorialDone"]);pastePlain=saved.ContainsKey("pastePlain")&&Convert.ToBoolean(saved["pastePlain"]);if(saved.ContainsKey("tabs"))showTabs=Convert.ToBoolean(saved["tabs"]);if(loadTheme&&saved.ContainsKey("dark"))darkTheme=Convert.ToBoolean(saved["dark"]);if(saved.ContainsKey("sidebarCollapsed"))sidebarCollapsed=Convert.ToBoolean(saved["sidebarCollapsed"]);if(saved.ContainsKey("sidebarWidth")){int width;if(Int32.TryParse(Convert.ToString(saved["sidebarWidth"]),out width)&&width>=180&&width<=480)sidebarWidth=width;}if(saved.ContainsKey("language")){string json,name,candidate=Convert.ToString(saved["language"]);uiLanguage=TryLocale(candidate,out json,out name)?candidate:"en";} }
    static void AddEditor(string name,string path) {if(String.IsNullOrWhiteSpace(path))return;try{path=Environment.ExpandEnvironmentVariables(path.Trim().Trim('"'));if(Path.IsPathRooted(path)&&String.Equals(Path.GetExtension(path),".exe",StringComparison.OrdinalIgnoreCase)&&File.Exists(path))editors[Path.GetFullPath(path)]=name;}catch{}}
    static void DiscoverEditors() {string local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),programs=Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),programs32=Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),system=Environment.GetFolderPath(Environment.SpecialFolder.System);var known=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase){{"Code.exe","Visual Studio Code"},{"Cursor.exe","Cursor"},{"VSCodium.exe","VSCodium"},{"sublime_text.exe","Sublime Text"},{"notepad++.exe","Notepad++"},{"Typora.exe","Typora"},{"notepad.exe","Notepad"}};AddEditor("Visual Studio Code",Path.Combine(local,@"Programs\Microsoft VS Code\Code.exe"));AddEditor("Cursor",Path.Combine(local,@"Programs\Cursor\Cursor.exe"));AddEditor("VSCodium",Path.Combine(local,@"Programs\VSCodium\VSCodium.exe"));AddEditor("Typora",Path.Combine(local,@"Programs\Typora\Typora.exe"));foreach(string dir in new[]{programs,programs32}){if(String.IsNullOrEmpty(dir))continue;AddEditor("Visual Studio Code",Path.Combine(dir,@"Microsoft VS Code\Code.exe"));AddEditor("Cursor",Path.Combine(dir,@"Cursor\Cursor.exe"));AddEditor("VSCodium",Path.Combine(dir,@"VSCodium\VSCodium.exe"));AddEditor("Sublime Text",Path.Combine(dir,@"Sublime Text\sublime_text.exe"));AddEditor("Sublime Text",Path.Combine(dir,@"Sublime Text 3\sublime_text.exe"));AddEditor("Notepad++",Path.Combine(dir,@"Notepad++\notepad++.exe"));AddEditor("Typora",Path.Combine(dir,@"Typora\Typora.exe"));}AddEditor("Notepad",Path.Combine(system,"notepad.exe"));foreach(var hive in new[]{RegistryHive.CurrentUser,RegistryHive.LocalMachine})foreach(var view in new[]{RegistryView.Registry64,RegistryView.Registry32})foreach(var item in known){try{using(var root=RegistryKey.OpenBaseKey(hive,view))using(var key=root.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\App Paths\"+item.Key)){if(key!=null)AddEditor(item.Value,key.GetValue(null) as string);}}catch{}}}
    static Dictionary<string,object> ReadSettings() {
        return Json().Deserialize<Dictionary<string,object>>(File.ReadAllText(SettingsPath,Encoding.UTF8));
    }
    static void LoadExternalEditors(Dictionary<string,object> saved) {
        editors.Clear();
        object list;
        if(saved.TryGetValue("externalEditors",out list)) {
            var items=list as System.Collections.IEnumerable;
            if(items!=null) foreach(object entry in items) {
                var item=entry as Dictionary<string,object>;
                if(item!=null) AddEditor(Convert.ToString(item["name"]),Convert.ToString(item["path"]));
            }
            return;
        }
        DiscoverEditors();
        var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach(var item in new Dictionary<string,string>(editors))
            if(!seen.Add(item.Value))editors.Remove(item.Key);
        object previous;
        if(saved.TryGetValue("editor",out previous) && previous is string && !editors.ContainsKey((string)previous))
            AddEditor(Path.GetFileNameWithoutExtension((string)previous),(string)previous);
    }
    static void ChangeEditors(string path,bool add) {
        ChangeSettings(saved => {
            LoadExternalEditors(saved);
            if(add) {
                if(editors.ContainsKey(path))return false;
                AddEditor(Path.GetFileNameWithoutExtension(path),path);
                if(!editors.ContainsKey(path))throw new IOException("Select an existing executable.");
            } else if(!editors.Remove(path)) return false;
            var items=new List<object>();
            foreach(var entry in editors)items.Add(new {path=entry.Key,name=entry.Value});
            saved["externalEditors"]=items;
            saved.Remove("editor");
            return true;
        });
    }
    static void SetSavedTheme(bool dark) {
        if (darkTheme == dark) return;
        darkTheme = dark;
        ViewerCaption.ThemeChanged();
    }
    static void LoadViewerSettings() {try{RefreshSettings(true);}catch{} }

    static HttpListener server;
    static DateTime lastRequest = DateTime.UtcNow;
    static string Mime(string p) { switch(Path.GetExtension(p).ToLowerInvariant()) { case ".pdf": return "application/pdf"; case ".png": return "image/png"; case ".jpg": case ".jpeg": return "image/jpeg"; case ".gif": return "image/gif"; case ".webp": return "image/webp"; case ".bmp": return "image/bmp"; case ".avif": return "image/avif"; case ".md": case ".markdown": case ".mdown": case ".txt": return "text/plain; charset=utf-8"; default:return null; } }
    sealed class FolderListing {
        public readonly List<FileInfo> Files=new List<FileInfo>();
        public readonly List<string> Directories=new List<string>();
    }
    static bool initialFolderPending;
    static FolderListing ReadFolder(string dir) {
        var listing=new FolderListing();
        try {
            foreach(var item in new DirectoryInfo(dir).EnumerateFileSystemInfos()) {
                if((item.Attributes&FileAttributes.ReparsePoint)!=0)continue;
                var file=item as FileInfo;
                if(file==null)listing.Directories.Add(item.Name);
                else if(Mime(file.Name)!=null)listing.Files.Add(file);
            }
        } catch(UnauthorizedAccessException) {} catch(IOException) {}
        return listing;
    }
    static void AddFolderListing(FolderListing listing,string alreadyListed=null) {
        var ids=new Dictionary<string,int>(StringComparer.OrdinalIgnoreCase);
        for(int id=0;id<paths.Count;id++)ids[paths[id]]=id;
        foreach(var file in listing.Files) {
            if(String.Equals(file.Name,alreadyListed,StringComparison.OrdinalIgnoreCase))continue;
            int id;
            if(!ids.TryGetValue(file.FullName,out id)){id=paths.Count;paths.Add(file.FullName);}
            entries.Add(new {path=file.Name,id,type=Mime(file.Name).Split(';')[0]});
        }
        directories.AddRange(listing.Directories);
    }
    static void Scan(string dir) {
        initialFolderPending=false;
        AddFolderListing(ReadFolder(dir));
    }
    static void SendManifest(HttpListenerContext c) {
        if(folder!=null)visitedFolders.Add(folder);
        var serializer=new JavaScriptSerializer { MaxJsonLength=int.MaxValue };
        Reply(c,Encoding.UTF8.GetBytes(serializer.Serialize(new {
            root=folder??"",initial=initial??"",files=entries,directories,truncated=false,
            canUp=folder!=null&&Directory.GetParent(folder)!=null,folderPending=initialFolderPending
        })),"application/json; charset=utf-8");
    }
    static void Reply(HttpListenerContext c, byte[] data, string type) { c.Response.ContentType=type; c.Response.Headers["Cache-Control"]="no-store"; c.Response.Headers["X-Content-Type-Options"]="nosniff"; c.Response.ContentLength64=data.Length; using(var s=c.Response.OutputStream) s.Write(data,0,data.Length); }
    static void Handle(HttpListenerContext c) { try { lastRequest=DateTime.UtcNow; string prefix="/"+token+"/", p=c.Request.Url.AbsolutePath; if(!p.StartsWith(prefix,StringComparison.Ordinal)) { c.Response.StatusCode=404;c.Response.Close();return; }
        string origin=c.Request.Headers["Origin"];if(origin!=null && origin!=c.Request.Url.GetLeftPart(UriPartial.Authority)){c.Response.StatusCode=403;c.Response.Close();return;}
        string route=p.Substring(prefix.Length);if(WorkspaceRoute(c,route))return; IntPtr owner=(route=="open"||route=="open-folder"||route=="choose-editor"||route=="native-open-with")?ViewerWindow():IntPtr.Zero;
        if(route=="") {
            edgePageRequested=true;
            string launchTitle=edgeStartupTitle;
            string html=viewerPage.Value;
            string page=darkTheme?html.Replace("<html lang=\"en\">","<html lang=\"en\" style=\"color-scheme:dark\">").Replace("name=\"theme-color\" content=\"#ffffff\"", "name=\"theme-color\" content=\"#202020\"").Replace("<body>","<body class=\"dark\">"):html;
            if(launchTitle!=null) {
                page=page.Replace("<title>MD/TXT EasyViewer</title>","<title>"+launchTitle+"</title>");
            }
            Reply(c,Encoding.UTF8.GetBytes(page),"text/html; charset=utf-8");return;
        }
        if(route=="math-renderer.js"||route=="document-format.js"||route=="inline-editor.js") { Reply(c,File.ReadAllBytes(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,route)),"text/javascript; charset=utf-8");return; }
        if(route=="icon.ico") { Reply(c,File.ReadAllBytes(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"app-icon.ico")),"image/x-icon");return; }
        if(route=="locales") {var list=new List<object>();if(Directory.Exists(LocaleDirectory)){foreach(string file in Directory.GetFiles(LocaleDirectory,"*.json")){string localeId=Path.GetFileNameWithoutExtension(file),json,name;if(TryLocale(localeId,out json,out name))list.Add(new {id=localeId,name=name});}}Reply(c,Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(list)),"application/json; charset=utf-8");return;}
        if(route.StartsWith("locale/",StringComparison.Ordinal)){string json,name;if(!TryLocale(route.Substring(7),out json,out name)){c.Response.StatusCode=404;c.Response.Close();return;}Reply(c,Encoding.UTF8.GetBytes(json),"application/json; charset=utf-8");return;}
        if(route=="viewer-settings"&&c.Request.HttpMethod=="GET") {
            lock(gate){SendJson(c,new {tabs=showTabs,pastePlain=pastePlain,dark=darkTheme,language=uiLanguage,sidebarWidth=sidebarWidth,sidebarCollapsed=sidebarCollapsed,tutorialNeeded=!tutorialDone});}
            return;
        }
        if(route=="editors") {
            lock(gate) {
                RefreshSettings();
                LoadExternalEditors(ReadSettings());
                var items=new List<object>();
                foreach(var item in editors)items.Add(new {path=item.Key,name=item.Value});
                SendJson(c,new {items,tabs=showTabs,pastePlain,dark=darkTheme,language=uiLanguage});
            }
            return;
        }
        if(route=="remove-editor" && c.Request.HttpMethod=="POST") {
            string path=RequestBody(c);
            lock(gate) ChangeEditors(path,false);
            SendJson(c,new {ok=true});
            return;
        }
        if(route=="native-open-with"&&c.Request.HttpMethod=="POST") { string selected;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))selected=reader.ReadToEnd();string document;lock(gate){if(folder==null){c.Response.StatusCode=404;c.Response.Close();return;}document=Path.GetFullPath(Path.Combine(folder,selected.Replace('/','\\')));if(!paths.Contains(document)||!File.Exists(document)){c.Response.StatusCode=404;c.Response.Close();return;}}int result=0;var t=new Thread(()=>WithForegroundOwner(owner,()=>{var before=OpenWithWindows();FocusNewChooser(owner,before);var info=new OpenAsInfo{File=document,Class=null,Flags=4};result=SHOpenWithDialog(owner,ref info);}));t.SetApartmentState(ApartmentState.STA);t.Start();t.Join();if(result<0&&result!=unchecked((int)0x800704C7)){c.Response.StatusCode=500;c.Response.Close();return;}Reply(c,Encoding.UTF8.GetBytes("{}"),"application/json; charset=utf-8");return; }
        if(route=="tutorial-complete" && c.Request.HttpMethod=="POST") {lock(gate){SaveSettings(new Dictionary<string,object>{{"tutorialDone",true}});tutorialDone=true;}Reply(c,Encoding.UTF8.GetBytes("{}"),"application/json; charset=utf-8");return;}
        if(route=="theme" && c.Request.HttpMethod=="POST") {
            string mode=RequestBody(c);
            if(mode!="light"&&mode!="dark"){c.Response.StatusCode=400;c.Response.Close();return;}
            lock(gate){bool requestedDark=mode=="dark";SaveSettings(new Dictionary<string,object>{{"dark",requestedDark}});SetSavedTheme(requestedDark);}
            SendJson(c,new {ok=true});return;
        }
        if(route=="sidebar-collapsed" && c.Request.HttpMethod=="POST") {string body;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))body=reader.ReadToEnd();if(body!="true"&&body!="false"){c.Response.StatusCode=400;c.Response.Close();return;}lock(gate){sidebarCollapsed=body=="true";SaveSettings(new Dictionary<string,object>{{"sidebarCollapsed",sidebarCollapsed}});}Reply(c,Encoding.UTF8.GetBytes("{}"),"application/json; charset=utf-8");return;}
        if(route=="sidebar-width" && c.Request.HttpMethod=="POST") {string body;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))body=reader.ReadToEnd();int width;if(!Int32.TryParse(body,out width)||width<180||width>480){c.Response.StatusCode=400;c.Response.Close();return;}lock(gate){sidebarWidth=width;SaveSettings(new Dictionary<string,object>{{"sidebarWidth",sidebarWidth}});}Reply(c,Encoding.UTF8.GetBytes("{}"),"application/json; charset=utf-8");return;}
        if(route=="index-search" && c.Request.HttpMethod=="POST") { string query;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))query=reader.ReadToEnd().Trim();if(query.Length==0||query.Length>256){c.Response.StatusCode=400;c.Response.Close();return;}var results=new List<object>();try{using(var connection=new OleDbConnection("Provider=Search.CollatorDSO;Extended Properties=\"Application=Windows\"")){connection.Open();using(var command=connection.CreateCommand()){string escaped=query.Replace("%","").Replace("_","").Replace("[","").Replace("]","").Replace("'","''");command.CommandText="SELECT System.ItemNameDisplay, System.ItemPathDisplay FROM SYSTEMINDEX WHERE (System.FileExtension = '.md' OR System.FileExtension = '.markdown' OR System.FileExtension = '.mdown' OR System.FileExtension = '.txt') AND System.ItemNameDisplay LIKE '%"+escaped+"%'";using(var rows=command.ExecuteReader()){while(rows.Read()){if(rows.IsDBNull(0)||rows.IsDBNull(1))continue;string name=rows.GetString(0),path=rows.GetString(1);if(name.IndexOf(query,StringComparison.OrdinalIgnoreCase)<0||!Path.IsPathRooted(path))continue;string hitId=Guid.NewGuid().ToString("N");lock(gate)indexHits[hitId]=path;results.Add(new {id=hitId,name=name,path=path});}}}}var serializer=new JavaScriptSerializer();serializer.MaxJsonLength=int.MaxValue;Reply(c,Encoding.UTF8.GetBytes(serializer.Serialize(results)),"application/json; charset=utf-8");}catch{c.Response.StatusCode=503;Reply(c,Encoding.UTF8.GetBytes("Could not query the Windows search index."),"text/plain; charset=utf-8");}return; }
        if(route=="index-open" && c.Request.HttpMethod=="POST") {string hitId;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))hitId=reader.ReadToEnd();lock(gate){string selected;if(!indexHits.TryGetValue(hitId,out selected)||!File.Exists(selected)||Mime(selected)==null){c.Response.StatusCode=404;c.Response.Close();return;}folder=Path.GetDirectoryName(selected);initial=Path.GetFileName(selected);paths.Clear();entries.Clear();directories.Clear();Scan(folder);}route="manifest";}
        if(route=="choose-editor" && c.Request.HttpMethod=="POST") { string chosen=null;var t=new Thread(()=>WithForegroundOwner(owner,()=>{using(var d=new OpenFileDialog()){d.Title=NativeText("native_editor_title","Choose editor application");d.Filter=NativeText("native_exe_filter","Applications")+"|*.exe";d.CheckFileExists=true;if((owner==IntPtr.Zero?d.ShowDialog():d.ShowDialog(new DialogOwner(owner)))==DialogResult.OK)chosen=d.FileName;}}));t.SetApartmentState(ApartmentState.STA);t.Start();t.Join();if(chosen==null){c.Response.StatusCode=204;c.Response.Close();return;}lock(gate){ChangeEditors(chosen,true);}Reply(c,Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(new {path=chosen,name=Path.GetFileNameWithoutExtension(chosen)})),"application/json; charset=utf-8");return; }
        if(route=="launch-editor"&&c.Request.HttpMethod=="POST") { string body;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))body=reader.ReadToEnd();var data=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(body);string editor=Convert.ToString(data["editor"]),selected=Convert.ToString(data["file"]),document=null;lock(gate){LoadExternalEditors(ReadSettings());if(!editors.ContainsKey(editor)||!File.Exists(editor)){c.Response.StatusCode=404;Reply(c,Encoding.UTF8.GetBytes("{\"code\":\"editor_missing\"}"),"application/json; charset=utf-8");return;}if(folder!=null){string requested=Path.GetFullPath(Path.Combine(folder,selected.Replace('/','\\')));document=paths.Find(x=>String.Equals(x,requested,StringComparison.OrdinalIgnoreCase));}if(document==null||!File.Exists(document)){c.Response.StatusCode=404;Reply(c,Encoding.UTF8.GetBytes("{\"code\":\"document_missing\"}"),"application/json; charset=utf-8");return;}}try{StartEditor(editor,document);}catch(System.ComponentModel.Win32Exception error){string code=error.NativeErrorCode==1223?"editor_elevation_cancelled":"editor_start_failed";c.Response.StatusCode=500;Reply(c,Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(new {code=code})),"application/json; charset=utf-8");return;}catch{c.Response.StatusCode=500;Reply(c,Encoding.UTF8.GetBytes("{\"code\":\"editor_start_failed\"}"),"application/json; charset=utf-8");return;}Reply(c,Encoding.UTF8.GetBytes("{}"),"application/json; charset=utf-8");return;}
        if(route=="set-editor"&&c.Request.HttpMethod=="POST") { string body;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))body=reader.ReadToEnd();var data=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(body);lock(gate){if(data.ContainsKey("tabs"))showTabs=Convert.ToBoolean(data["tabs"]);bool requestedDark=data.ContainsKey("dark")?Convert.ToBoolean(data["dark"]):darkTheme;if(data.ContainsKey("language")){string json,name,candidate=Convert.ToString(data["language"]);if(!TryLocale(candidate,out json,out name)){c.Response.StatusCode=400;c.Response.Close();return;}uiLanguage=candidate;}var changes=new Dictionary<string,object>();if(data.ContainsKey("pastePlain")){pastePlain=Convert.ToBoolean(data["pastePlain"]);changes["pastePlain"]=pastePlain;}if(data.ContainsKey("tabs"))changes["tabs"]=showTabs;if(data.ContainsKey("dark"))changes["dark"]=requestedDark;if(data.ContainsKey("language"))changes["language"]=uiLanguage;SaveSettings(changes);SetSavedTheme(requestedDark);}Reply(c,Encoding.UTF8.GetBytes("{}"),"application/json; charset=utf-8");return;}

        if(route=="open" && c.Request.HttpMethod=="POST") { string chosen=null; var dialogThread=new Thread(()=>{using(var dialog=new OpenFileDialog()){dialog.Title=NativeText("native_open_title","Open document");dialog.Filter=NativeText("native_file_filter","Markdown and text files")+"|*.md;*.markdown;*.mdown;*.txt;*.pdf";dialog.CheckFileExists=true;if((owner==IntPtr.Zero?dialog.ShowDialog():dialog.ShowDialog(new DialogOwner(owner)))==DialogResult.OK)chosen=dialog.FileName;}});dialogThread.SetApartmentState(ApartmentState.STA);dialogThread.Start();dialogThread.Join();if(chosen==null){c.Response.StatusCode=204;c.Response.Close();return;}lock(gate){folder=Path.GetDirectoryName(chosen);initial=Path.GetFileName(chosen);paths.Clear();entries.Clear();directories.Clear();Scan(folder);}route="manifest"; }
        if(route=="open-folder" && c.Request.HttpMethod=="POST") { string chosen=null;var t=new Thread(()=>{using(var dialog=new FolderBrowserDialog()){dialog.Description="Choose a folder";if((owner==IntPtr.Zero?dialog.ShowDialog():dialog.ShowDialog(new DialogOwner(owner)))==DialogResult.OK)chosen=dialog.SelectedPath;}});t.SetApartmentState(ApartmentState.STA);t.Start();t.Join();if(chosen==null){c.Response.StatusCode=204;c.Response.Close();return;}lock(gate){folder=chosen;initial="";paths.Clear();entries.Clear();directories.Clear();Scan(folder);}route="manifest"; }
        if(route=="open-tab" && c.Request.HttpMethod=="POST") { string selected;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))selected=reader.ReadToEnd();lock(gate){selected=Path.GetFullPath(selected.Replace('/','\\'));if(!openedDocuments.Contains(selected)||!File.Exists(selected)){c.Response.StatusCode=404;c.Response.Close();return;}folder=Path.GetDirectoryName(selected);initial=Path.GetFileName(selected);paths.Clear();entries.Clear();directories.Clear();Scan(folder);}route="manifest"; }
        if(route=="resolve" && c.Request.HttpMethod=="POST") { string body;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))body=reader.ReadToEnd();var j=new JavaScriptSerializer();var req=j.Deserialize<Dictionary<string,string>>(body);lock(gate){string baseName=req["base"],link=Uri.UnescapeDataString(req["link"].Split('#')[0].Split('?')[0]);if(folder==null||Path.IsPathRooted(link)||link.Contains(":")){c.Response.StatusCode=404;c.Response.Close();return;}string baseFile=Path.GetFullPath(Path.Combine(folder,baseName.Replace('/','\\')));if(!paths.Contains(baseFile)){c.Response.StatusCode=404;c.Response.Close();return;}string target=Path.GetFullPath(Path.Combine(Path.GetDirectoryName(baseFile),link.Replace('/','\\')));string type=Mime(target);if(type==null||!File.Exists(target)||(File.GetAttributes(target)&FileAttributes.ReparsePoint)!=0){c.Response.StatusCode=404;c.Response.Close();return;}int index=paths.IndexOf(target);if(index<0){index=paths.Count;paths.Add(target);}Reply(c,Encoding.UTF8.GetBytes(j.Serialize(new {id=index,type=type.Split(';')[0]})),"application/json; charset=utf-8");return;} }
        if(route=="browse" && c.Request.HttpMethod=="POST") { string name;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))name=reader.ReadToEnd();lock(gate){if(folder==null||!directories.Contains(name)){c.Response.StatusCode=404;c.Response.Close();return;}string dest=Path.Combine(folder,name);if(!Directory.Exists(dest)||(File.GetAttributes(dest)&FileAttributes.ReparsePoint)!=0){c.Response.StatusCode=404;c.Response.Close();return;}folder=dest;initial="";paths.Clear();entries.Clear();directories.Clear();Scan(folder);}route="manifest"; }
        if(route=="up" && c.Request.HttpMethod=="POST") { lock(gate){var parent=folder==null?null:Directory.GetParent(folder);if(parent!=null){folder=parent.FullName;initial="";paths.Clear();entries.Clear();directories.Clear();Scan(folder);}}route="manifest"; }
        if(route=="keep-document" && c.Request.HttpMethod=="POST") {string selected;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))selected=reader.ReadToEnd();lock(gate){selected=Path.GetFullPath(selected.Replace('/','\\'));if(!openedDocuments.Contains(selected)||!File.Exists(selected)||Mime(selected)==null){c.Response.StatusCode=404;c.Response.Close();return;}int documentId=paths.FindIndex(x=>String.Equals(x,selected,StringComparison.OrdinalIgnoreCase));if(documentId<0){documentId=paths.Count;paths.Add(selected);}Reply(c,Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(new {id=documentId,type=Mime(selected).Split(';')[0]})),"application/json; charset=utf-8");return;}}
        if(route=="folder-history" && c.Request.HttpMethod=="POST") {string requested;using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8))requested=reader.ReadToEnd();lock(gate){if(!visitedFolders.Contains(requested)||!Directory.Exists(requested)||(File.GetAttributes(requested)&FileAttributes.ReparsePoint)!=0){c.Response.StatusCode=404;c.Response.Close();return;}folder=requested;initial="";paths.Clear();entries.Clear();directories.Clear();Scan(folder);}route="manifest";}
        if(route=="manifest") { lock(gate)SendManifest(c);return; }
        if(route=="startup-folder"&&c.Request.HttpMethod=="GET") {
            string dir;
            lock(gate)dir=initialFolderPending?folder:null;
            var listing=dir==null?null:ReadFolder(dir);
            lock(gate) {
                if(initialFolderPending&&listing!=null) {
                    AddFolderListing(listing,entries.Count>0?initial:null);
                    initialFolderPending=false;
                }
                SendManifest(c);
            }
            return;
        }
        int id; if(route.StartsWith("file/") && int.TryParse(route.Substring(5),out id)) { lock(gate) { if(id>=0 && id<paths.Count) { string file=paths[id];byte[] contents=File.ReadAllBytes(file);openedDocuments.Add(file);Reply(c,contents,Mime(file));return; } } }
        c.Response.StatusCode=404;c.Response.Close();
    } catch { try { c.Response.StatusCode=404;c.Response.Close(); } catch {} } }
    [STAThread] static void Main(string[] args) { try {
        string target=args.Length>0?Path.GetFullPath(args[0]):null;
        if(!AcquireInstance(target,Array.IndexOf(args,"--new-window")>=0))return;
        foreach(string arg in args){if(arg.StartsWith("--handoff=")&&Regex.IsMatch(arg.Substring(10),"\\A[a-f0-9]{32}\\z"))handoffTicket=Path.Combine(Path.GetDirectoryName(SettingsPath),"handoff-"+arg.Substring(10));}
        if(target!=null && File.Exists(target)) { folder=Path.GetDirectoryName(target); initial=Path.GetFileName(target); }
        else if(target!=null && Directory.Exists(target)) { folder=target; initial=""; }
        else { folder=Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);if(String.IsNullOrEmpty(folder)||!Directory.Exists(folder))folder=null; initial=""; }
        if(folder!=null) {
            folder=Path.GetFullPath(folder);
            initialFolderPending=true;
            string type=String.IsNullOrEmpty(initial)?null:Mime(initial);
            try {
                if(type!=null&&(File.GetAttributes(target)&FileAttributes.ReparsePoint)==0) {
                    paths.Add(target);
                    entries.Add(new {path=initial,id=0,type=type.Split(';')[0]});
                }
            } catch(UnauthorizedAccessException) {} catch(IOException) {}
        }
        EnsureInitialSettings();LoadViewerSettings();token=Guid.NewGuid().ToString("N");
        var socket=new TcpListener(IPAddress.Loopback,0);socket.Start();int port=((IPEndPoint)socket.LocalEndpoint).Port;socket.Stop();server=new HttpListener();server.Prefixes.Add("http://127.0.0.1:"+port+"/");server.Start();
        string edge=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),@"Microsoft\Edge\Application\msedge.exe");if(!File.Exists(edge))throw new Exception("Microsoft Edge was not found.");
        string url="http://127.0.0.1:"+port+"/"+token+"/";
        if(ownsInstance)File.WriteAllText(endpointFile,url);
        if(Array.IndexOf(args,"--test-server")>=0){ServeRequests();return;}
        var listener=new Thread(ServeRequests) { IsBackground=true };
        listener.Start();
        RunViewerWindow(edge,url,listener);
    } catch(Exception e) { MessageBox.Show(e.Message,"MD/TXT EasyViewer",MessageBoxButtons.OK,MessageBoxIcon.Error); } finally {if(server!=null)server.Close();ReleaseInstance();} }

    static bool ViewerConnected() {
        return BrowserWindowId != 0 || DateTime.UtcNow-heartbeat<TimeSpan.FromSeconds(sawHeartbeat?90:120);
    }
    static void ServeRequests() {
        try {
            while(ViewerConnected()) {
                var pending=server.BeginGetContext(null,null);
                using(var ready=pending.AsyncWaitHandle){while(ViewerConnected()&&!ready.WaitOne(1000)){} }
                if(!ViewerConnected())break;
                var request=server.EndGetContext(pending);
                ThreadPool.QueueUserWorkItem(_=>Handle(request));
            }
        } catch(HttpListenerException) {} catch(ObjectDisposedException) {}
        finally {server.Close();}
    }
}
