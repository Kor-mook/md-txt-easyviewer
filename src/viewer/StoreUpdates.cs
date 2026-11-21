using System;
using System.Runtime.InteropServices;
using System.Globalization;
using System.IO;
using System.Net;
using System.Threading.Tasks;
using Windows.ApplicationModel;
using Windows.Services.Store;

static partial class MarkdownViewer {
    [ComImport, Guid("3E68D4BD-7135-4D10-8018-9FB6D9F33FA1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IInitializeWithWindow { void Initialize(IntPtr owner); }

    static volatile string availableUpdate;
    static readonly TaskCompletionSource<bool> storeCheck=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
    static void CheckStoreUpdate(System.Windows.Forms.IWin32Window owner) {
        try {
            uint length=0;
            if(GetCurrentPackageFullName(ref length,null)!=122)return;
            var current=Package.Current.Id;
            var context=StoreContext.GetDefault();
            ((IInitializeWithWindow)(object)context).Initialize(owner.Handle);
            var operation=context.GetAppAndOptionalStorePackageUpdatesAsync();
            operation.Completed=(result,status)=>{
                try {
                    foreach(var update in result.GetResults()) {
                        if(update.Package.Id.FamilyName==current.FamilyName) {
                            availableUpdate=update.Package.Id.FullName;
                            break;
                        }
                    }
                } catch(Exception error) {System.Diagnostics.Trace.TraceWarning("Store update check: {0}",error.Message);}
                finally {storeCheck.TrySetResult(true);}
            };
        } catch(Exception error) {
            System.Diagnostics.Trace.TraceWarning("Store update check: {0}",error.Message);
            storeCheck.TrySetResult(false);
        }
    }

    const string StoreProduct="9NH6VL2C69ZL";
    const string PackageFamily="Forcomfortable.MDTXTEasyViewer_6byd9jrkh0g0j";
    static readonly Lazy<Task<string>> publicUpdate=new Lazy<Task<string>>(
        ()=>Task.Run((Func<string>)ReadPublicStoreVersion));

    // Unpackaged desktop builds have no StoreContext identity. Read the full retail
    // SKU for this market and compare only this viewer's compatible main package.
    sealed class Catalog { public Product Product {get;set;} }
    sealed class Product { public string ProductId {get;set;} public Offer[] DisplaySkuAvailabilities {get;set;} }
    sealed class Offer { public Sku Sku {get;set;} }
    sealed class Sku { public string SkuType {get;set;} public Properties Properties {get;set;} }
    sealed class Properties { public Listing[] Packages {get;set;} }
    sealed class Listing {
        public string PackageFamilyName {get;set;}
        public string PackageFullName {get;set;}
        public Platform[] PlatformDependencies {get;set;}
    }
    sealed class Platform { public string PlatformName {get;set;} public long MinVersion {get;set;} }

    static string NewerCatalogVersion(string json,Version installed,Version os) {
        var catalog=Json().Deserialize<Catalog>(json);
        if(catalog==null || catalog.Product==null || catalog.Product.ProductId!=StoreProduct)return null;
        Version latest=installed;
        long osVersion=((long)os.Major<<48)|((long)os.Minor<<32)|((long)os.Build<<16)|(ushort)Math.Max(0,os.Revision);
        foreach(var offer in catalog.Product.DisplaySkuAvailabilities??new Offer[0]) {
            if(offer.Sku==null || offer.Sku.SkuType!="full" || offer.Sku.Properties==null)continue;
            foreach(var entry in offer.Sku.Properties.Packages??new Listing[0]) {
                if(entry.PackageFamilyName!=PackageFamily || entry.PackageFullName==null)continue;
                var id=entry.PackageFullName.Split('_');
                if(id.Length!=5 || id[0]+"_"+id[4]!=PackageFamily || id[3]!="" || (id[2]!="x64" && id[2]!="neutral"))continue;
                if(entry.PlatformDependencies==null || !Array.Exists(entry.PlatformDependencies,
                    platform=>platform.PlatformName=="Windows.Desktop" && platform.MinVersion<=osVersion))continue;
                Version candidate;
                if(Version.TryParse(id[1],out candidate) && candidate>latest)latest=candidate;
            }
        }
        return latest>installed?latest.ToString():null;
    }

    static string ReadPublicStoreVersion() {
        try {
            string market=RegionInfo.CurrentRegion.TwoLetterISORegionName;
            string url="https://displaycatalog.mp.microsoft.com/v7.0/products/"+StoreProduct+
                "?market="+Uri.EscapeDataString(market)+"&languages=en-US";
            // Framework executables otherwise default to legacy TLS protocols.
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            var request=(HttpWebRequest)WebRequest.Create(url);
            request.AllowAutoRedirect=false;
            request.Timeout=5000;
            request.ReadWriteTimeout=5000;
            using(var response=(HttpWebResponse)request.GetResponse())
            using(var reader=new StreamReader(response.GetResponseStream())) {
                if(response.StatusCode!=HttpStatusCode.OK)return null;
                var installed=new Version(System.Diagnostics.FileVersionInfo.GetVersionInfo(ApplicationPath()).FileVersion);
                return NewerCatalogVersion(reader.ReadToEnd(),installed,Environment.OSVersion.Version);
            }
        } catch(Exception error) {System.Diagnostics.Trace.TraceWarning("Store catalog: {0}",error.Message);return null;}
    }

    static async void SendUpdateNotice(System.Net.HttpListenerContext request) {
        try {
            uint length=0;
            if(GetCurrentPackageFullName(ref length,null)==122)await storeCheck.Task.ConfigureAwait(false);
            else availableUpdate=await publicUpdate.Value.ConfigureAwait(false);
            string update=availableUpdate;
            SendJson(request,new {available=update!=null,notify=update!=null && ClaimUpdateNotice(update)});
        } catch {try {request.Response.Abort();} catch(ObjectDisposedException) {}}
    }

    static bool ClaimUpdateNotice(string update) {
        bool claimed=false;
        ChangeSettings(saved => {
            object seen;
            if(saved.TryGetValue("lastUpdateNotice",out seen) && Equals(seen,update))return false;
            saved["lastUpdateNotice"]=update;
            claimed=true;
            return true;
        });
        return claimed;
    }
}
