param([switch]$NoPause)
$ErrorActionPreference = 'Stop'
try {
    $source = $PSScriptRoot
    $destination = Join-Path $env:LOCALAPPDATA 'Programs\MDTXEasyViewer'
    $exe = Join-Path $destination 'MarkdownViewer.exe'
    $required = @('MarkdownViewer.exe','index.html','math-renderer.js','workspace.js','outline.js','workspace.css','app-icon.ico','USER_GUIDE.md','사용법.txt','uninstall.ps1')
    foreach ($file in $required) { if (-not (Test-Path -LiteralPath (Join-Path $source $file) -PathType Leaf)) { throw "Missing setup file: $file" } }
    if (-not (Test-Path -LiteralPath (Join-Path $source 'locales\en.json') -PathType Leaf) -or -not (Test-Path -LiteralPath (Join-Path $source 'locales\ko.json') -PathType Leaf)) { throw 'Language files are missing.' }
    $running = Get-CimInstance Win32_Process -Filter "Name = 'MarkdownViewer.exe'" | Where-Object { $_.ExecutablePath -eq $exe }
    if ($running) { throw 'Close all installed MD/TXT EasyViewer windows before running setup again.' }
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    $transaction=Join-Path $destination ('.update-'+[Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $transaction -Force | Out-Null
    $replaced=New-Object 'System.Collections.Generic.List[string]'
    $newFiles=New-Object 'System.Collections.Generic.List[string]'
    try {
        foreach($file in $required){
            $staged=Join-Path $transaction $file
            Copy-Item -LiteralPath (Join-Path $source $file) -Destination $staged
            if((Get-FileHash -LiteralPath $staged).Hash -ne (Get-FileHash -LiteralPath (Join-Path $source $file)).Hash){throw "Copy verification failed: $file"}
        }
        foreach($file in $required){
            $target=Join-Path $destination $file
            $staged=Join-Path $transaction $file
            if(Test-Path -LiteralPath $target){[IO.File]::Replace($staged,$target,(Join-Path $transaction ($file+'.previous')));$replaced.Add($file)}
            else {[IO.File]::Move($staged,$target);$newFiles.Add($file)}
        }
    } catch {
        foreach($file in $replaced){Copy-Item -LiteralPath (Join-Path $transaction ($file+'.previous')) -Destination (Join-Path $destination $file) -Force}
        foreach($file in $newFiles){Remove-Item -LiteralPath (Join-Path $destination $file) -Force}
        throw
    } finally {
        # Remove only files this transaction created; never recurse over an install directory.
        foreach($file in $required){foreach($suffix in @('','.previous')){
            $staged=Join-Path $transaction ($file+$suffix)
            if(Test-Path -LiteralPath $staged -PathType Leaf){Remove-Item -LiteralPath $staged -Force}
        }}
        if((Get-ChildItem -LiteralPath $transaction -Force | Measure-Object).Count -eq 0){[IO.Directory]::Delete($transaction)}
    }
    New-Item -ItemType Directory -Path (Join-Path $destination 'locales') -Force | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $source 'locales') -Filter '*.json' -File | ForEach-Object { $target = Join-Path (Join-Path $destination 'locales') $_.Name; if ($_.Name -in @('en.json','ko.json') -or -not (Test-Path -LiteralPath $target)) { Copy-Item -LiteralPath $_.FullName -Destination $target } }
    $name = 'MD/TXT EasyViewer'
    $progId = 'MDTXEasyViewer.Document'
    $classes = 'HKCU:\Software\Classes'
    $app = Join-Path $classes 'Applications\MarkdownViewer.exe'
    $program = Join-Path $classes $progId
    $capability = 'HKCU:\Software\MDTXEasyViewer\Capabilities'
    foreach ($key in @($app, "$app\DefaultIcon", "$app\shell\open\command", "$app\SupportedTypes", $program, "$program\DefaultIcon", "$program\shell\open\command", $capability, "$capability\FileAssociations", 'HKCU:\Software\RegisteredApplications')) { New-Item -Path $key -Force | Out-Null }
    Set-ItemProperty -Path $app -Name FriendlyAppName -Value $name
    Set-ItemProperty -Path $app -Name ApplicationDescription -Value 'Markdown and text file viewer'
    Set-Item -Path "$app\DefaultIcon" -Value ('"' + $exe + '",0')
    $command = '"' + $exe + '" "%1"'
    Set-Item -Path "$app\shell\open\command" -Value $command
    Set-Item -Path $program -Value $name
    Set-ItemProperty -Path $program -Name FriendlyTypeName -Value $name
    Set-Item -Path "$program\DefaultIcon" -Value ('"' + $exe + '",0')
    Set-Item -Path "$program\shell\open\command" -Value $command
    Set-ItemProperty -Path $capability -Name ApplicationName -Value $name
    Set-ItemProperty -Path $capability -Name ApplicationDescription -Value 'Markdown and text file viewer'
    Set-ItemProperty -Path 'HKCU:\Software\RegisteredApplications' -Name 'MDTXT EasyViewer' -Value 'Software\MDTXEasyViewer\Capabilities'
    foreach ($extension in @('.md','.markdown','.mdown','.txt')) {
        New-ItemProperty -Path "$app\SupportedTypes" -Name $extension -Value '' -PropertyType String -Force | Out-Null
        New-ItemProperty -Path "$capability\FileAssociations" -Name $extension -Value $progId -PropertyType String -Force | Out-Null
        $openWith = Join-Path $classes "$extension\OpenWithProgids"
        New-Item -Path $openWith -Force | Out-Null
        New-ItemProperty -Path $openWith -Name $progId -Value '' -PropertyType String -Force | Out-Null
    }
    $shortcutPath = Join-Path ([Environment]::GetFolderPath('Programs')) 'MD TXT EasyViewer.lnk'
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $exe
    $shortcut.WorkingDirectory = $destination
    $shortcut.IconLocation = "$exe,0"
    $shortcut.Description = $name
    $shortcut.Save()
    $uninstallKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MDTXEasyViewer'
    New-Item -Path $uninstallKey -Force | Out-Null
    Set-ItemProperty -Path $uninstallKey -Name DisplayName -Value $name
    Set-ItemProperty -Path $uninstallKey -Name DisplayVersion -Value '1.1.0'
    Set-ItemProperty -Path $uninstallKey -Name InstallLocation -Value $destination
    Set-ItemProperty -Path $uninstallKey -Name DisplayIcon -Value $exe
    $uninstallScript=Join-Path $destination 'uninstall.ps1'
    Set-ItemProperty -Path $uninstallKey -Name UninstallString -Value ('powershell.exe -NoProfile -ExecutionPolicy Bypass -File "'+$uninstallScript+'"')
    Write-Host "Installed: $destination"
    Write-Host 'Choose MD/TXT EasyViewer in Windows Settings > Apps > Default apps.'
} catch { Write-Host $_ -ForegroundColor Red; if (-not $NoPause) { Read-Host 'Press Enter to exit' }; exit 1 }
if (-not $NoPause) { Read-Host 'Press Enter to exit' }
