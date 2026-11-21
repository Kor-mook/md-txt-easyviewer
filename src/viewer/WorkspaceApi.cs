using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Collections.Generic;
using System.Web.Script.Serialization;

static partial class MarkdownViewer {
    const string StoreWebUrl="https://apps.microsoft.com/detail/9NH6VL2C69ZL";
    const string StoreAppUrl="ms-windows-store://pdp/?ProductId=9NH6VL2C69ZL";
    [System.Runtime.InteropServices.DllImport("kernel32.dll",CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
    static extern int GetCurrentPackageFullName(ref uint length,StringBuilder name);
    static object AppInfo(){
        string version=FileVersionInfo.GetVersionInfo(ApplicationPath()).FileVersion;
        bool packaged=false;
        uint length=0;
        if(GetCurrentPackageFullName(ref length,null)==122 && length>0 && length<32768){
            var name=new StringBuilder((int)length);
            if(GetCurrentPackageFullName(ref length,name)==0){
                var parts=name.ToString().Split('_');Version packageVersion;
                if(parts.Length>=2 && Version.TryParse(parts[1],out packageVersion)){version=packageVersion.ToString();packaged=true;}
            }
        }
        return new {version,packaged,storeUrl=StoreWebUrl,updateAvailable=availableUpdate!=null};
    }
    static readonly Queue<string> incoming=new Queue<string>();
    static Mutex instanceMutex;
    static bool ownsInstance;
    static string endpointFile;
    static bool sawHeartbeat;
    static string handoffTicket;
    static DateTime heartbeat=DateTime.UtcNow;
    static JavaScriptSerializer Json() {return new JavaScriptSerializer{MaxJsonLength=DocumentStore.Limit*2};}
    static void SendJson(HttpListenerContext c,object value) {Reply(c,Encoding.UTF8.GetBytes(Json().Serialize(value)),"application/json; charset=utf-8");}
    static string RequestBody(HttpListenerContext c) {
        if(c.Request.ContentLength64>DocumentStore.Limit*2)throw new IOException("Request too large.");
        using(var reader=new StreamReader(c.Request.InputStream,Encoding.UTF8)){var result=new StringBuilder();var buffer=new char[4096];int count;while((count=reader.Read(buffer,0,buffer.Length))>0){result.Append(buffer,0,count);if(result.Length>DocumentStore.Limit*2)throw new IOException("Request too large.");}return result.ToString();}
    }
    static bool WorkspaceRoute(HttpListenerContext c,string route) {
        if(route=="app-info" && c.Request.HttpMethod=="GET"){SendJson(c,AppInfo());return true;}
        if(route=="workspace.js"||route=="outline.js"||route=="workspace.css"){Reply(c,File.ReadAllBytes(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,route)),route.EndsWith("js")?"text/javascript":"text/css");return true;}
        if(route=="heartbeat"){sawHeartbeat=true;heartbeat=DateTime.UtcNow;bool windowReady=edgeStartupTitle==null;if(windowReady&&handoffTicket!=null){File.WriteAllText(handoffTicket,"ready");handoffTicket=null;}SendJson(c,new {ok=true,windowReady});return true;}
        if(route=="incoming"){lock(gate){SendJson(c,incoming.ToArray());incoming.Clear();}return true;}
        if(route=="feedback" && c.Request.HttpMethod=="GET"){lock(gate){var data=Json().Deserialize<Dictionary<string,object>>(File.ReadAllText(SettingsPath));object invite;SendJson(c,new {url=data.TryGetValue("discordInvite",out invite)?Convert.ToString(invite):""});}return true;}
        if(c.Request.HttpMethod!="POST")return false;
        if(route=="update-notice"){
            SendUpdateNotice(c);
            return true;
        }
        if(route=="store-updates"){
            try{Process.Start(new ProcessStartInfo(StoreAppUrl){UseShellExecute=true});SendJson(c,new {opened="store"});}
            catch(System.ComponentModel.Win32Exception){try{Process.Start(new ProcessStartInfo(StoreWebUrl){UseShellExecute=true});SendJson(c,new {opened="web"});}catch{c.Response.StatusCode=503;SendJson(c,new {error="Could not open Microsoft Store."});}}
            return true;
        }
        if(route=="feedback"){
            string value=RequestBody(c);Uri invite;
            if(!Uri.TryCreate(value,UriKind.Absolute,out invite)||invite.Scheme!="https"||!String.IsNullOrEmpty(invite.UserInfo)||!invite.IsDefaultPort||!(invite.Host=="discord.gg"||(invite.Host=="discord.com"&&invite.AbsolutePath.StartsWith("/invite/")))){c.Response.StatusCode=400;SendJson(c,new {error="Invalid Discord invite."});return true;}
            lock(gate)SaveSettings(new Dictionary<string,object>{{"discordInvite",invite.AbsoluteUri}});SendJson(c,new {ok=true});return true;
        }
        if(route=="share-file" || route=="copy-file") {
            string path = Path.GetFullPath(RequestBody(c));
            lock(gate) {
                if(!openedDocuments.Contains(path) || !File.Exists(path)) {
                    c.Response.StatusCode = 404;
                    SendJson(c, new {error="Document is unavailable."});
                    return true;
                }
            }
            try {
                if(route=="share-file") { SendJson(c,new {opened=ViewerCaption.ShareFile(path)}); return true; }
                ViewerCaption.CopyFile(path);
            }
            catch(Exception error) { c.Response.StatusCode=503; SendJson(c,new {error=error.GetBaseException().Message}); return true; }
            SendJson(c, new {ok=true});
            return true;
        }
        if(route=="default-apps"){Process.Start(new ProcessStartInfo("ms-settings:defaultapps"){UseShellExecute=true});SendJson(c,new {ok=true});return true;}
        if (route == "forward") {
            string path = RequestBody(c);
            if (path.Length > 0) {
                path = Path.GetFullPath(path);
                if (!File.Exists(path) || Mime(path) == null) throw new IOException("Unsupported file.");
                lock (gate) {
                    openedDocuments.Add(path);
                    incoming.Enqueue(path);
                }
            }
            SendJson(c, new {ok = true, window = BrowserWindowId});
            return true;
        }
        if(route=="detach") {
            string path=Path.GetFullPath(RequestBody(c));lock(gate){if(!openedDocuments.Contains(path))throw new IOException("Document was not opened.");}
            string ticket=Guid.NewGuid().ToString("N"),receipt=Path.Combine(Path.GetDirectoryName(SettingsPath),"handoff-"+ticket);
            try {Process.Start(new ProcessStartInfo(ApplicationPath(),"\""+path+"\" --new-window --handoff="+ticket){UseShellExecute=false});
                for(int attempt=0;attempt<150&&!File.Exists(receipt);attempt++)Thread.Sleep(100);
                if(!File.Exists(receipt)){c.Response.StatusCode=504;SendJson(c,new {error="The new window has not confirmed readiness. The original tab was retained."});}
                else SendJson(c,new {ok=true});
            }finally{if(File.Exists(receipt))File.Delete(receipt);}return true;
        }
        if(route!="document-read"&&route!="document-save")return false;
        try {
            var data=Json().Deserialize<Dictionary<string,string>>(RequestBody(c));string path=Path.GetFullPath(data["path"]);
            lock(gate){if(!openedDocuments.Contains(path)||Mime(path)==null||!Mime(path).StartsWith("text/"))throw new IOException("Document was not opened.");
                var snapshot=route=="document-read"?DocumentStore.Read(path):DocumentStore.Save(path,data["revision"],data["text"]);SendJson(c,snapshot);}
        }catch(InvalidOperationException){c.Response.StatusCode=409;SendJson(c,new {error="The file changed on disk. Reload or copy your draft before continuing."});}
        catch(Exception error){c.Response.StatusCode=400;SendJson(c,new {error=error.Message});}
        return true;
    }
    static string ApplicationPath(){return System.Reflection.Assembly.GetExecutingAssembly().Location;}
    static bool AcquireInstance(string target,bool detached) {
        if(detached)return true;
        string key;using(var sha=System.Security.Cryptography.SHA256.Create())key=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(ApplicationPath().ToLowerInvariant()))).Replace("-","").Substring(0,24);
        endpointFile=Path.Combine(Path.GetDirectoryName(SettingsPath),"instance-"+key+".txt");
        instanceMutex=new Mutex(false,@"Local\MDTXEasyViewer-"+key);
        try{ownsInstance=instanceMutex.WaitOne(0);}catch(AbandonedMutexException){ownsInstance=true;}
        if(ownsInstance)return true;
        for (int attempt = 0; attempt < 40; attempt++) {
            string reply;
            try {
                var endpoint = File.ReadAllText(endpointFile);
                Uri uri;
                if (!Uri.TryCreate(endpoint, UriKind.Absolute, out uri) || uri.Host != "127.0.0.1" || uri.Scheme != "http")
                    throw new IOException("Invalid endpoint.");
                using (var client = new WebClient()) {
                    client.Encoding = Encoding.UTF8;
                    reply = client.UploadString(endpoint + "forward", target ?? "");
                }
            } catch {
                Thread.Sleep(100);
                continue;
            }
            object window;
            if (Json().Deserialize<Dictionary<string,object>>(reply).TryGetValue("window", out window))
                ActivateForwardedWindow(Convert.ToInt64(window));
            return false;
        }
        throw new IOException("The existing window did not respond. Close it before reopening the app.");
    }
    static void ReleaseInstance(){if(ownsInstance){try{File.Delete(endpointFile);}catch{}instanceMutex.ReleaseMutex();}if(instanceMutex!=null)instanceMutex.Dispose();}
}
