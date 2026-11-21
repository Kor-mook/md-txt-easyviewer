using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;

// No third-party dependencies. Revision hashes cover bytes, including the BOM.
static class DocumentStore {
    public const int Limit = 8 * 1024 * 1024;
    public sealed class Snapshot { public string text; public string revision; public string encoding; }
    static Encoding Detect(byte[] bytes, out int skip) {
        skip=0;
        if(bytes.Length>=4 && ((bytes[0]==0xff && bytes[1]==0xfe && bytes[2]==0 && bytes[3]==0) || (bytes[0]==0 && bytes[1]==0 && bytes[2]==0xfe && bytes[3]==0xff)))throw new IOException("UTF-32 is not supported for editing.");
        if(bytes.Length>=3 && bytes[0]==239 && bytes[1]==187 && bytes[2]==191){skip=3;return new UTF8Encoding(true,true);}
        if(bytes.Length>=2 && bytes[0]==255 && bytes[1]==254){skip=2;return new UnicodeEncoding(false,true,true);}
        if(bytes.Length>=2 && bytes[0]==254 && bytes[1]==255){skip=2;return new UnicodeEncoding(true,true,true);}
        return new UTF8Encoding(false,true);
    }
    static string Hash(byte[] bytes) {using(var sha=SHA256.Create())return Convert.ToBase64String(sha.ComputeHash(bytes));}
    static byte[] Bytes(string path) {using(var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){if(stream.Length>Limit)throw new IOException("Editing is limited to 8 MB.");byte[] data=new byte[(int)stream.Length];int offset=0,count;while(offset<data.Length && (count=stream.Read(data,offset,data.Length-offset))>0)offset+=count;if(offset!=data.Length)throw new IOException("Incomplete read.");return data;}}
    public static Snapshot Read(string path) {var bytes=Bytes(path);int skip;var encoding=Detect(bytes,out skip);string text=encoding.GetString(bytes,skip,bytes.Length-skip);if(text.IndexOf('\0')>=0)throw new IOException("Binary files cannot be edited.");return new Snapshot{text=text,revision=Hash(bytes),encoding=encoding.WebName};}
    public static Snapshot Save(string path,string expected,string text) {
        if(text==null||text.Length>Limit||text.IndexOf('\0')>=0)throw new IOException("Invalid document content.");
        var before=Bytes(path);if(Hash(before)!=expected)throw new InvalidOperationException("conflict");
        if((File.GetAttributes(path)&(FileAttributes.ReadOnly|FileAttributes.ReparsePoint))!=0)throw new IOException("This file cannot be replaced safely.");
        int skip;var encoding=Detect(before,out skip);var body=encoding.GetBytes(text);var bom=encoding.GetPreamble();if(body.Length+bom.Length>Limit)throw new IOException("Editing is limited to 8 MB.");
        string temp=Path.Combine(Path.GetDirectoryName(path),".easyviewer-"+Guid.NewGuid().ToString("N")+".tmp");
        string backup=path+".easyviewer.bak";
        try {
            using(var output=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){output.Write(bom,0,bom.Length);output.Write(body,0,body.Length);output.Flush(true);}
            if(Hash(Bytes(path))!=expected)throw new InvalidOperationException("conflict");
            // Keep the replaced bytes for recovery, including an external write racing the final check.
            File.Replace(temp,path,backup);
            return Read(path);
        } finally {if(File.Exists(temp))File.Delete(temp);}
    }
}
