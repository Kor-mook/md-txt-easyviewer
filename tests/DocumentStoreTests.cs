using System;
using System.IO;
using System.Text;
class DocumentStoreTests {
    static int checks;
    static void Check(bool ok,string name){if(!ok)throw new Exception(name);checks++;}
    static void Main(){string dir=Path.Combine(Path.GetTempPath(),"EasyViewerTests-"+Guid.NewGuid().ToString("N"));Directory.CreateDirectory(dir);
        try{foreach(var encoding in new Encoding[]{new UTF8Encoding(false,true),new UTF8Encoding(true,true),new UnicodeEncoding(false,true,true),new UnicodeEncoding(true,true,true)}){
            string path=Path.Combine(dir,"test.txt");File.WriteAllText(path,"한글\r\noriginal",encoding);var first=DocumentStore.Read(path);var saved=DocumentStore.Save(path,first.revision,"수정\r\nnew");Check(saved.text=="수정\r\nnew","Unicode roundtrip");Check(saved.encoding==first.encoding,"encoding preserved");Check(File.ReadAllText(path+".easyviewer.bak")==first.text,"backup");
            File.WriteAllText(path,"external",encoding);bool conflict=false;try{DocumentStore.Save(path,saved.revision,"lost");}catch(InvalidOperationException){conflict=true;}Check(conflict&&File.ReadAllText(path)=="external","external conflict");
        }
        string invalid=Path.Combine(dir,"invalid.txt");File.WriteAllBytes(invalid,new byte[]{255,254,0,0,65,0,0,0});bool rejected=false;try{DocumentStore.Read(invalid);}catch(IOException){rejected=true;}Check(rejected,"UTF32 rejected");
        File.WriteAllBytes(invalid,new byte[]{0xc0,0xaf});rejected=false;try{DocumentStore.Read(invalid);}catch(DecoderFallbackException){rejected=true;}Check(rejected,"invalid UTF8 rejected");
        string ro=Path.Combine(dir,"readonly.txt");File.WriteAllText(ro,"original");var snap=DocumentStore.Read(ro);File.SetAttributes(ro,FileAttributes.ReadOnly);rejected=false;try{DocumentStore.Save(ro,snap.revision,"new");}catch(IOException){rejected=true;}finally{File.SetAttributes(ro,FileAttributes.Normal);}Check(rejected&&File.ReadAllText(ro)=="original","read-only unchanged");
        Console.WriteLine(checks+" document-store checks passed.");
        }finally{Directory.Delete(dir,true);}
    }
}
