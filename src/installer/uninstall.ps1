param([switch]$NoPause)
$ErrorActionPreference='Stop'
$destination=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Programs\MDTXEasyViewer'))
if([IO.Path]::GetFullPath($PSScriptRoot) -ne $destination){throw 'Run the installed uninstaller only.'}
$exe=Join-Path $destination 'MarkdownViewer.exe'
if(Get-CimInstance Win32_Process -Filter "Name = 'MarkdownViewer.exe'" | Where-Object {$_.ExecutablePath -eq $exe}){throw 'Close all EasyViewer windows and wait 90 seconds before uninstalling.'}
$command='"'+$exe+'" "%1"'
$classes='HKCU:\Software\Classes'
foreach($key in @('Applications\MarkdownViewer.exe','MDTXEasyViewer.Document')){
    $path=Join-Path $classes $key
    $registration=Get-Item -LiteralPath "$path\shell\open\command" -ErrorAction SilentlyContinue
    if($registration -and $registration.GetValue('') -eq $command){Remove-Item -LiteralPath $path -Recurse -Force}
}
foreach($ext in @('.md','.markdown','.mdown','.txt')){Remove-ItemProperty -LiteralPath "$classes\$ext\OpenWithProgids" -Name 'MDTXEasyViewer.Document' -ErrorAction SilentlyContinue}
Remove-ItemProperty -LiteralPath 'HKCU:\Software\RegisteredApplications' -Name 'MDTXT EasyViewer' -ErrorAction SilentlyContinue
foreach($key in @('HKCU:\Software\MDTXEasyViewer','HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MDTXEasyViewer')){if(Test-Path -LiteralPath $key){Remove-Item -LiteralPath $key -Recurse -Force}}
$shortcut=Join-Path ([Environment]::GetFolderPath('Programs')) 'MD TXT EasyViewer.lnk'
if(Test-Path -LiteralPath $shortcut){$shell=New-Object -ComObject WScript.Shell;if($shell.CreateShortcut($shortcut).TargetPath -eq $exe){Remove-Item -LiteralPath $shortcut}}
# Delete only known app files; retain custom locales, settings, documents and backups.
foreach($name in @('MarkdownViewer.exe','index.html','math-renderer.js','workspace.js','outline.js','workspace.css','app-icon.ico','USER_GUIDE.md','사용법.txt','install.ps1','install.cmd','locales\en.json','locales\ko.json','uninstall.ps1')){
    $target=[IO.Path]::GetFullPath((Join-Path $destination $name))
    if(-not $target.StartsWith($destination+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Unexpected uninstall path.'}
    if(Test-Path -LiteralPath $target -PathType Leaf){Remove-Item -LiteralPath $target -Force}
}
Write-Host 'Application removed. User settings, custom languages and document backups were retained.'
if(-not $NoPause){Read-Host 'Press Enter to exit'}
