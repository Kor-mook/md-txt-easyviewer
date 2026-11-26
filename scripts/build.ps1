param([string]$ViewerOutput, [string]$IntermediateOutput)
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$output = Join-Path $project 'build'
if (-not $ViewerOutput) { $ViewerOutput = Join-Path $output 'viewer' }
$ViewerOutput = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ViewerOutput)
$source = Join-Path $project 'src\viewer'
$icon = Join-Path $project 'assets\app-icon.ico'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw '.NET Framework 4.x C# compiler not found.' }
[xml]$manifest = Get-Content -LiteralPath (Join-Path $project 'src\store\AppxManifest.xml') -Raw
$version = [string]$manifest.Package.Identity.Version
if ($version -notmatch '^\d+\.\d+\.\d+\.\d+$') { throw 'Invalid package version.' }
New-Item -ItemType Directory -Path $output,$viewerOutput,(Join-Path $viewerOutput 'locales') -Force | Out-Null
if (-not $IntermediateOutput) { $IntermediateOutput = $output }
New-Item -ItemType Directory -Path $IntermediateOutput -Force | Out-Null
$versionSource = Join-Path $IntermediateOutput 'VersionInfo.cs'
[IO.File]::WriteAllText($versionSource, ('[assembly: System.Reflection.AssemblyFileVersion("'+$version+'")]'), [Text.UTF8Encoding]::new($false))
$viewerManifest = Join-Path $source 'viewer.manifest'
$startupScript = Join-Path $source 'desktop-startup.js'
$gac = Join-Path $env:WINDIR 'Microsoft.NET\assembly\GAC_MSIL'
$shareReferences = foreach ($assembly in 'System.Runtime.WindowsRuntime','System.Runtime','System.Runtime.InteropServices.WindowsRuntime') {
    $dll = Get-ChildItem -LiteralPath (Join-Path $gac $assembly) -Recurse -Filter "$assembly.dll" -File | Select-Object -First 1
    if (-not $dll) { throw "Missing .NET Framework assembly $assembly" }
    "/reference:$($dll.FullName)"
}
$metadata = Join-Path $env:WINDIR 'System32\WinMetadata'
$shareReferences += foreach ($namespace in 'ApplicationModel','Storage','Foundation','Services') {
    "/reference:$metadata\Windows.$namespace.winmd"
}
& $compiler /nologo /target:winexe $shareReferences "/win32manifest:$viewerManifest" "/resource:$startupScript,desktop-startup.js" "/win32icon:$icon" "/out:$viewerOutput\MarkdownViewer.exe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.Data.dll (Join-Path $source 'MarkdownViewer.cs') (Join-Path $source 'DocumentStore.cs') (Join-Path $source 'WorkspaceApi.cs') (Join-Path $source 'SearchApi.cs') (Join-Path $source 'StoreUpdates.cs') (Join-Path $source 'FileSharing.cs') (Join-Path $source 'ViewerFrame.cs') (Join-Path $source 'ViewerCaption.cs') $versionSource
if ($LASTEXITCODE -ne 0) { throw 'Viewer compilation failed.' }
foreach ($name in @('index.html','math-renderer.js','document-format.js','inline-editor.js','workspace.js','outline.js','workspace.css')) { Copy-Item -LiteralPath (Join-Path $source $name) -Destination $viewerOutput -Force }
Copy-Item -LiteralPath $icon -Destination $viewerOutput -Force
Copy-Item -LiteralPath (Join-Path $project 'USER_GUIDE.md'),(Join-Path $project '사용법.txt') -Destination $viewerOutput -Force
Get-ChildItem -LiteralPath (Join-Path $source 'locales') -Filter '*.json' -File | Copy-Item -Destination (Join-Path $viewerOutput 'locales') -Force
Write-Host "Development viewer: $viewerOutput\MarkdownViewer.exe (version $version)"
Write-Host 'For Store submission, run scripts/build-msix.ps1. No standalone installer is generated.'
