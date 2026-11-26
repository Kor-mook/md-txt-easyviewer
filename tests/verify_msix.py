"""Verify a generated Store package without installing it.

Usage: python tests/verify_msix.py path/to/package.msix
"""
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
from urllib.parse import quote
import struct
import sys
import xml.etree.ElementTree as ET
import zipfile

project = Path(__file__).resolve().parents[1]
package = Path(sys.argv[1]).resolve()
ns = {
    'f': 'http://schemas.microsoft.com/appx/manifest/foundation/windows10',
    'u': 'http://schemas.microsoft.com/appx/manifest/uap/windows10',
    'u3': 'http://schemas.microsoft.com/appx/manifest/uap/windows10/3',
    'b': 'http://schemas.microsoft.com/appx/2010/blockmap',
}
logos = {'StoreLogo': 50, 'Square44x44Logo': 44, 'Square150x150Logo': 150}
expected = {'app-icon.ico', 'index.html', 'MarkdownViewer.exe', 'math-renderer.js','document-format.js','inline-editor.js', 'workspace.js', 'outline.js', 'workspace.css',
            'USER_GUIDE.md', '사용법.txt',
            'AppxManifest.xml', 'AppxBlockMap.xml', '[Content_Types].xml'}
for locale in (project/'src'/'viewer'/'locales').glob('*.json'):
    expected.add('locales/' + locale.name)
for logo in logos:
    expected.update('Assets/' + logo + suffix + '.png' for suffix in ('', '.scale-200', '.scale-400'))

with zipfile.ZipFile(package) as archive:
    assert archive.testzip() is None, 'ZIP checksum failure'
    names = {__import__('urllib.parse', fromlist=['unquote']).unquote(n) for n in archive.namelist()}
    assert names == expected, 'Unexpected or missing package files: ' + repr(names ^ expected)
    manifest = ET.fromstring(archive.read('AppxManifest.xml'))
    identity = manifest.find('f:Identity', ns)
    assert identity.attrib == {'Name': 'Forcomfortable.MDTXTEasyViewer',
        'Publisher': 'CN=5435422F-01CB-4C60-B567-0F6B7B47DFF0',
        'Version': ET.parse(project/'src'/'store'/'AppxManifest.xml').getroot().find('f:Identity', ns).attrib['Version'], 'ProcessorArchitecture': 'x64'}
    assert manifest.find('f:Properties/f:PublisherDisplayName', ns).text == 'Kor-mook'
    association = manifest.find('.//u3:FileTypeAssociation', ns)
    assert association.attrib['Parameters'] == '"%1"'
    assert [e.text for e in association.findall('u:SupportedFileTypes/u:FileType', ns)] == ['.md', '.markdown', '.mdown', '.txt']
    for logo, base in logos.items():
        for suffix, scale in (('',1),('.scale-200',2),('.scale-400',4)):
            data = archive.read('Assets/' + logo + suffix + '.png')
            assert data[:8] == b'\x89PNG\r\n\x1a\n'
            assert struct.unpack('>II', data[16:24]) == (base*scale, base*scale)
    blockmap = ET.fromstring(archive.read('AppxBlockMap.xml'))
    covered = set()
    for item in blockmap.findall('b:File', ns):
        name = item.attrib['Name'].replace('\\', '/')
        data = archive.read(quote(name, safe='/'))
        assert len(data) == int(item.attrib['Size'])
        blocks = item.findall('b:Block', ns)
        assert len(blocks) == (len(data) + 65535) // 65536
        for i, block in enumerate(blocks):
            assert b64encode(sha256(data[i*65536:(i+1)*65536]).digest()).decode() == block.attrib['Hash'], name
        covered.add(name)
    assert covered == expected - {'AppxBlockMap.xml', '[Content_Types].xml'}
    for name in sorted({'MarkdownViewer.exe','index.html','math-renderer.js','document-format.js','inline-editor.js', 'workspace.js', 'outline.js', 'workspace.css','app-icon.ico','USER_GUIDE.md','사용법.txt'} | {n for n in expected if n.startswith('locales/')}):
        assert archive.read(quote(name, safe='/')) == (project/'build'/'viewer'/name).read_bytes(), name
    print('PASS: identity, publisher, file associations, logos, contents, and SHA-256 block map')
    print('SHA-256:',sha256(package.read_bytes()).hexdigest())
