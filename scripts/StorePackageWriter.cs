using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;

// Calls the Windows Appx Packaging API; no external packaging tool is required.
internal static class StorePackageWriter {
    [StructLayout(LayoutKind.Sequential)] struct PackageSettings { [MarshalAs(UnmanagedType.Bool)] public bool ForceZip32; public IntPtr HashMethod; }
    [ComImport, Guid("BEB94909-E451-438B-B5A7-D79E767B75D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAppxFactory { void CreatePackageWriter([MarshalAs(UnmanagedType.Interface)] IStream output, ref PackageSettings settings, [MarshalAs(UnmanagedType.Interface)] out IAppxPackageWriter writer); void CreatePackageReader([MarshalAs(UnmanagedType.Interface)] IStream input, out IntPtr reader); void CreateManifestReader([MarshalAs(UnmanagedType.Interface)] IStream input, out IntPtr reader); }
    [ComImport, Guid("9099E33B-246F-41E4-881A-008EB613F858"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAppxPackageWriter { void AddPayloadFile([MarshalAs(UnmanagedType.LPWStr)] string name, [MarshalAs(UnmanagedType.LPWStr)] string contentType, int compression, [MarshalAs(UnmanagedType.Interface)] IStream stream); void Close([MarshalAs(UnmanagedType.Interface)] IStream manifest); }
    [DllImport("shlwapi.dll", CharSet=CharSet.Unicode, PreserveSig=true)] static extern int SHCreateStreamOnFileEx(string path, uint mode, uint attributes, bool create, IntPtr template, out IStream stream);
    [DllImport("urlmon.dll", CharSet=CharSet.Unicode, PreserveSig=true)] static extern int CreateUri(string uri, uint flags, uint reserved, out IntPtr result);
    static IStream Open(string path, bool write) { IStream stream; Marshal.ThrowExceptionForHR(SHCreateStreamOnFileEx(path, write?0x1012u:0x20u, 0, write, IntPtr.Zero, out stream)); return stream; }
    static string ContentType(string path) { switch(Path.GetExtension(path).ToLowerInvariant()) {case ".png": return "image/png"; case ".html": return "text/html"; case ".js": return "text/javascript"; case ".json": return "application/json"; case ".xml": return "application/xml"; case ".md": case ".txt": return "text/plain"; default:return "application/octet-stream";} }
    [STAThread] static int Main(string[] args) {
        if(args.Length!=2) {Console.Error.WriteLine("Usage: StorePackageWriter <input-directory> <output.msix>");return 2;}
        string root=Path.GetFullPath(args[0]),output=Path.GetFullPath(args[1]);
        IStream outputStream=null, manifestStream=null; IAppxPackageWriter writer=null; IAppxFactory factory=null; IntPtr uri=IntPtr.Zero;
        try {
            string manifest=Path.Combine(root,"AppxManifest.xml");
            if(!File.Exists(manifest))throw new FileNotFoundException("Package manifest missing",manifest);
            if(File.Exists(output))throw new IOException("Output already exists: "+output);
            factory=(IAppxFactory)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("5842A140-FF9F-4166-8F5C-62F5B7B0C781")));
            IStream validationStream=null;IntPtr validationReader=IntPtr.Zero;
            try{validationStream=Open(manifest,false);factory.CreateManifestReader(validationStream,out validationReader);}
            finally{if(validationReader!=IntPtr.Zero)Marshal.Release(validationReader);if(validationStream!=null)Marshal.ReleaseComObject(validationStream);}
            Marshal.ThrowExceptionForHR(CreateUri("http://www.w3.org/2001/04/xmlenc#sha256",0,0,out uri));
            var settings=new PackageSettings{ForceZip32=false,HashMethod=uri};
            outputStream=Open(output,true);factory.CreatePackageWriter(outputStream,ref settings,out writer);
            foreach(string file in Directory.GetFiles(root,"*",SearchOption.AllDirectories)) {
                if(String.Equals(file,manifest,StringComparison.OrdinalIgnoreCase))continue;
                string name=file.Substring(root.TrimEnd(Path.DirectorySeparatorChar).Length+1);
                IStream input=null;try{input=Open(file,false);try{writer.AddPayloadFile(name,ContentType(file),0,input);}catch(Exception error){throw new IOException("Could not add package file: "+name,error);}}finally{if(input!=null)Marshal.ReleaseComObject(input);}
            }
            manifestStream=Open(manifest,false);writer.Close(manifestStream);
            Marshal.ReleaseComObject(manifestStream);manifestStream=null;
            Marshal.ReleaseComObject(writer);writer=null;
            Marshal.ReleaseComObject(outputStream);outputStream=null;
            IStream checkStream=null;IntPtr packageReader=IntPtr.Zero;
            try{checkStream=Open(output,false);factory.CreatePackageReader(checkStream,out packageReader);}
            finally{if(packageReader!=IntPtr.Zero)Marshal.Release(packageReader);if(checkStream!=null)Marshal.ReleaseComObject(checkStream);}
            Console.WriteLine("Created and opened by Windows: "+output);return 0;
        } catch(Exception error){Console.Error.WriteLine(error.ToString());return 1;}
        finally {if(manifestStream!=null)Marshal.ReleaseComObject(manifestStream);if(writer!=null)Marshal.ReleaseComObject(writer);if(outputStream!=null)Marshal.ReleaseComObject(outputStream);if(uri!=IntPtr.Zero)Marshal.Release(uri);if(factory!=null)Marshal.ReleaseComObject(factory);}
    }
}
