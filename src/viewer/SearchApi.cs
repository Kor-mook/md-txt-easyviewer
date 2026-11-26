using System;
using System.Collections.Generic;
using System.Data.OleDb;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

// Sidebar file search: the Windows search index plus a bounded file system walk for locations the index does not cover.
//
// POST index-search  {"query":"...","folder":"<optional visited folder>"}
//   -> {"results":[{"id","name","path","folder","kind":"file"|"folder","location":bool}],"truncated":bool,"indexAvailable":bool}
// POST index-open    <id>  -> manifest of the folder; a file id opens that file, a folder id browses that folder.
// POST index-folder  <id>  -> manifest of the folder that contains the hit (or the hit itself when it is a folder).
static partial class MarkdownViewer {
    const int SearchScanLimit=200, SearchIndexLimit=300, SearchTotalLimit=300, SearchTermLimit=8;
    const int SearchScanMilliseconds=1500, SearchIndexMilliseconds=2500;
    const int SearchMaxDepth=8, SearchMaxDirectories=20000, SearchMaxEntries=300000, SearchHitMemory=20000;
    static readonly string[] SearchExtensions={".md",".markdown",".mdown",".txt",".pdf"};
    static readonly string[] SearchSkippedDirectories={".git","node_modules"};
    static int searchEpoch;

    [DllImport("shell32.dll")]
    static extern int SHGetKnownFolderPath([MarshalAs(UnmanagedType.LPStruct)] Guid id,uint flags,IntPtr token,out IntPtr path);

    sealed class SearchHit {
        public string FullPath,Name,Folder;
        public DateTime Modified;
        public bool IsFolder,Location;
    }
    sealed class IndexSearch {
        public readonly List<SearchHit> Hits=new List<SearchHit>();
        public volatile bool Ok;
        public bool Limited;
    }

    static bool IsSearchDocument(string name) {
        string extension;
        try {extension=Path.GetExtension(name);} catch(ArgumentException) {return false;}
        foreach(string candidate in SearchExtensions)
            if(String.Equals(extension,candidate,StringComparison.OrdinalIgnoreCase))return true;
        return false;
    }

    static string CleanSearchQuery(string raw) {
        return (raw??"").Trim().Trim('"').Trim();
    }

    static List<string> SearchTerms(string query) {
        var terms=new List<string>();
        foreach(string part in query.Split((char[])null,StringSplitOptions.RemoveEmptyEntries))
            if(terms.Count<SearchTermLimit)terms.Add(part);
        return terms;
    }

    static bool NameHasAllTerms(string name,List<string> terms) {
        foreach(string term in terms)
            if(name.IndexOf(term,StringComparison.OrdinalIgnoreCase)<0)return false;
        return true;
    }

    // Windows Search SQL LIKE: bracket-escape the wildcard characters so they compare literally.
    static string EscapeLike(string term) {
        return term.Replace("[","[[]").Replace("%","[%]").Replace("_","[_]").Replace("'","''");
    }

    static string KnownDownloadsFolder() {
        IntPtr buffer=IntPtr.Zero;
        try {
            if(SHGetKnownFolderPath(new Guid("374DE290-123F-4565-9164-39C4925E467B"),0,IntPtr.Zero,out buffer)==0&&buffer!=IntPtr.Zero)return Marshal.PtrToStringUni(buffer);
        } catch {}
        finally {if(buffer!=IntPtr.Zero)Marshal.FreeCoTaskMem(buffer);}
        string profile=Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        return String.IsNullOrEmpty(profile)?null:Path.Combine(profile,"Downloads");
    }

    static void AddSearchRoot(List<string> roots,string dir) {
        if(String.IsNullOrEmpty(dir))return;
        try {
            string full=Path.GetFullPath(dir);
            if(!Directory.Exists(full))return;
            foreach(string existing in roots)
                if(String.Equals(existing,full,StringComparison.OrdinalIgnoreCase))return;
            roots.Add(full);
        } catch {}
    }

    // System.ItemPathDisplay shows localized folder names (C:\사용자\...) that cannot be opened; System.ItemUrl is the real path.
    static string IndexedPath(string url,string display) {
        if(!String.IsNullOrEmpty(url)&&url.StartsWith("file:",StringComparison.OrdinalIgnoreCase)) {
            string candidate=url.Substring(5).Replace('/','\\');
            if(Regex.IsMatch(candidate,@"^(?:[a-zA-Z]:\\|\\\\)"))return candidate;
        }
        return display;
    }

    static bool QuerySearchIndex(List<string> terms,IndexSearch search) {
        var where=new StringBuilder();
        foreach(string term in terms)where.Append(" AND System.FileName LIKE '%").Append(EscapeLike(term)).Append("%'");
        string sql="SELECT TOP "+(SearchIndexLimit+1)+" System.FileName, System.ItemUrl, System.ItemPathDisplay, System.DateModified FROM SYSTEMINDEX WHERE (System.FileExtension = '.md' OR System.FileExtension = '.markdown' OR System.FileExtension = '.mdown' OR System.FileExtension = '.txt' OR System.FileExtension = '.pdf')"+where;
        using(var connection=new OleDbConnection("Provider=Search.CollatorDSO;Extended Properties=\"Application=Windows\""))
        using(var command=connection.CreateCommand()) {
            connection.Open();
            command.CommandText=sql;
            using(var rows=command.ExecuteReader()) {
                while(rows.Read()) {
                    if(search.Hits.Count>=SearchIndexLimit){search.Limited=true;break;}
                    string name=rows.IsDBNull(0)?null:Convert.ToString(rows.GetValue(0));
                    string path=IndexedPath(rows.IsDBNull(1)?null:Convert.ToString(rows.GetValue(1)),rows.IsDBNull(2)?null:Convert.ToString(rows.GetValue(2)));
                    if(String.IsNullOrEmpty(name)||String.IsNullOrEmpty(path)||!Path.IsPathRooted(path))continue;
                    // The SQL pre-filter is only a hint: the literal comparison below is authoritative.
                    if(!IsSearchDocument(name)||!NameHasAllTerms(name,terms))continue;
                    DateTime modified=DateTime.MinValue;
                    if(!rows.IsDBNull(3)&&rows.GetValue(3) is DateTime)modified=((DateTime)rows.GetValue(3)).ToUniversalTime();
                    search.Hits.Add(new SearchHit{FullPath=path,Name=name,Folder=Path.GetDirectoryName(path),Modified=modified});
                }
            }
        }
        return true;
    }

    static bool SkipSearchDirectory(FileSystemInfo item) {
        if((item.Attributes&(FileAttributes.ReparsePoint|FileAttributes.Hidden|FileAttributes.System))!=0)return true;
        foreach(string skipped in SearchSkippedDirectories)
            if(String.Equals(item.Name,skipped,StringComparison.OrdinalIgnoreCase))return true;
        return false;
    }

    // Breadth-first walk of several roots in turn, so one huge folder cannot starve the others.
    // Returns true only when the result limit cut the list short. Time, depth and entry limits stop the walk
    // silently: they are hit by most searches in a large profile, and the index usually covers those places.
    static bool ScanForSearch(List<string> roots,List<string> terms,int epoch,List<SearchHit> found) {
        var queues=new List<Queue<KeyValuePair<string,int>>>();
        foreach(string root in roots) {
            var queue=new Queue<KeyValuePair<string,int>>();
            queue.Enqueue(new KeyValuePair<string,int>(root,0));
            queues.Add(queue);
        }
        var seen=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var clock=Stopwatch.StartNew();
        int directoriesRead=0,entriesRead=0;
        bool truncated=false,more=true;
        while(more) {
            more=false;
            foreach(var queue in queues) {
                if(queue.Count==0)continue;
                more=true;
                if(epoch!=searchEpoch)return truncated;
                if(found.Count>=SearchScanLimit)return true;
                if(clock.ElapsedMilliseconds>=SearchScanMilliseconds||directoriesRead>=SearchMaxDirectories||entriesRead>=SearchMaxEntries)return truncated;
                var item=queue.Dequeue();
                if(!seen.Add(item.Key))continue;
                directoriesRead++;
                try {
                    foreach(var entry in new DirectoryInfo(item.Key).EnumerateFileSystemInfos()) {
                        if((++entriesRead&255)==0&&(clock.ElapsedMilliseconds>=SearchScanMilliseconds||epoch!=searchEpoch))break;
                        var file=entry as FileInfo;
                        if(file==null) {
                            if(SkipSearchDirectory(entry))continue;
                            if(item.Value>=SearchMaxDepth)continue;
                            queue.Enqueue(new KeyValuePair<string,int>(entry.FullName,item.Value+1));
                        } else if((file.Attributes&(FileAttributes.ReparsePoint|FileAttributes.Hidden|FileAttributes.System))==0&&IsSearchDocument(file.Name)&&NameHasAllTerms(file.Name,terms)) {
                            found.Add(new SearchHit{FullPath=file.FullName,Name=file.Name,Folder=item.Key,Modified=file.LastWriteTimeUtc});
                            if(found.Count>=SearchScanLimit){truncated=true;break;}
                        }
                    }
                } catch(UnauthorizedAccessException) {} catch(IOException) {}
            }
        }
        return truncated;
    }

    static SearchHit PastedLocation(string query) {
        try {
            if(query.Length<3||query.IndexOfAny(Path.GetInvalidPathChars())>=0||!Regex.IsMatch(query,@"^(?:[a-zA-Z]:[\\/]|\\\\)"))return null;
            string full=Path.GetFullPath(query);
            if(Directory.Exists(full)) {
                if((File.GetAttributes(full)&FileAttributes.ReparsePoint)!=0)return null;
                string trimmed=full.TrimEnd('\\');
                string name=Path.GetFileName(trimmed);
                return new SearchHit{FullPath=full,Name=String.IsNullOrEmpty(name)?full:name,Folder=Path.GetDirectoryName(trimmed)??full,IsFolder=true,Location=true};
            }
            if(File.Exists(full)&&IsSearchDocument(full))
                return new SearchHit{FullPath=full,Name=Path.GetFileName(full),Folder=Path.GetDirectoryName(full),Location=true};
        } catch {}
        return null;
    }

    static int SearchRank(SearchHit hit,string firstTerm) {
        return hit.Name.StartsWith(firstTerm,StringComparison.OrdinalIgnoreCase)?0:1;
    }

    static void ReplyBadRequest(HttpListenerContext c) {
        c.Response.StatusCode=400;
        c.Response.Close();
    }

    static bool SearchRoute(HttpListenerContext c,string route) {
        if(c.Request.HttpMethod!="POST")return false;
        if(route=="index-search"){SendSearchResults(c);return true;}
        if(route=="index-open"||route=="index-folder"){OpenSearchHit(c,route=="index-folder");return true;}
        return false;
    }

    static void SendSearchResults(HttpListenerContext c) {
        string query,asked=null;
        try {
            var request=Json().Deserialize<Dictionary<string,object>>(RequestBody(c));
            object value;
            query=CleanSearchQuery(request.TryGetValue("query",out value)?Convert.ToString(value):null);
            if(request.TryGetValue("folder",out value))asked=Convert.ToString(value);
        } catch {ReplyBadRequest(c);return;}
        if(query.Length==0||query.Length>256){ReplyBadRequest(c);return;}

        int epoch=Interlocked.Increment(ref searchEpoch);
        string startFolder;
        List<string> visited;
        lock(gate) {
            startFolder=folder;
            if(!String.IsNullOrEmpty(asked)&&visitedFolders.Contains(asked))startFolder=asked;
            visited=new List<string>(visitedFolders);
        }

        var merged=new List<SearchHit>();
        bool truncated=false,indexAvailable=false;
        SearchHit location=PastedLocation(query);
        if(location==null) {
            var terms=SearchTerms(query);
            var index=new IndexSearch();
            var worker=new Thread(()=>{try{QuerySearchIndex(terms,index);index.Ok=true;}catch{}}){IsBackground=true};
            worker.Start();

            var roots=new List<string>();
            AddSearchRoot(roots,startFolder);
            AddSearchRoot(roots,Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
            AddSearchRoot(roots,Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments));
            AddSearchRoot(roots,KnownDownloadsFolder());
            foreach(string visitedFolder in visited)AddSearchRoot(roots,visitedFolder);
            var scanned=new List<SearchHit>();
            truncated=ScanForSearch(roots,terms,epoch,scanned);

            if(worker.Join(SearchIndexMilliseconds)&&index.Ok) {
                indexAvailable=true;
                if(index.Limited)truncated=true;
                merged.AddRange(index.Hits);
            }
            var known=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach(var hit in merged)known.Add(hit.FullPath);
            foreach(var hit in scanned)if(known.Add(hit.FullPath))merged.Add(hit);

            string firstTerm=terms[0];
            merged.Sort((a,b)=>{
                int rank=SearchRank(a,firstTerm).CompareTo(SearchRank(b,firstTerm));
                if(rank!=0)return rank;
                int recent=b.Modified.CompareTo(a.Modified);
                if(recent!=0)return recent;
                rank=String.Compare(a.Name,b.Name,StringComparison.CurrentCultureIgnoreCase);
                return rank!=0?rank:String.Compare(a.FullPath,b.FullPath,StringComparison.OrdinalIgnoreCase);
            });
            if(merged.Count>SearchTotalLimit){merged.RemoveRange(SearchTotalLimit,merged.Count-SearchTotalLimit);truncated=true;}
        } else {
            merged.Add(location);
            indexAvailable=true;
        }

        var results=new List<object>();
        lock(gate) {
            if(indexHits.Count>SearchHitMemory)indexHits.Clear();
            foreach(var hit in merged) {
                string id=Guid.NewGuid().ToString("N");
                indexHits[id]=hit.FullPath;
                results.Add(new {id,name=hit.Name,path=hit.FullPath,folder=hit.Folder,kind=hit.IsFolder?"folder":"file",location=hit.Location});
            }
        }
        SendJson(c,new {results,truncated,indexAvailable});
    }

    static void OpenSearchHit(HttpListenerContext c,bool folderOnly) {
        string hitId;
        try {hitId=RequestBody(c);} catch {ReplyBadRequest(c);return;}
        lock(gate) {
            string selected,target=null,document=null;
            if(!indexHits.TryGetValue(hitId,out selected)){c.Response.StatusCode=404;c.Response.Close();return;}
            try {
                if(Directory.Exists(selected)) {
                    if((File.GetAttributes(selected)&FileAttributes.ReparsePoint)==0)target=selected;
                } else if(File.Exists(selected)&&IsSearchDocument(selected)) {
                    target=Path.GetDirectoryName(selected);
                    if(!folderOnly)document=Path.GetFileName(selected);
                }
            } catch(IOException) {} catch(UnauthorizedAccessException) {}
            if(target==null||!Directory.Exists(target)){c.Response.StatusCode=404;c.Response.Close();return;}
            folder=target;
            initial=document??"";
            paths.Clear();entries.Clear();directories.Clear();
            Scan(folder);
            SendManifest(c);
        }
    }
}
