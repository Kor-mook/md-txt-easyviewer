param()
$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$storeBuild = Join-Path $project 'build\store'
$viewerBuild = Join-Path $project 'build\viewer'
$manifest = Join-Path $project 'src\store\AppxManifest.xml'
[xml]$packageManifest = Get-Content -LiteralPath $manifest -Raw
$version = [string]$packageManifest.Package.Identity.Version
$package = Join-Path $storeBuild ('MD-TXT-EasyViewer-' + $version + '-' + [Guid]::NewGuid().ToString('N').Substring(0,8) + '.msix')
$writer = Join-Path $storeBuild 'StorePackageWriter.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The .NET Framework 4.x compiler was not found.' }
if (Test-Path -LiteralPath $package) { throw "Package already exists: $package. Move it before rebuilding." }
& (Join-Path $PSScriptRoot 'build.ps1')
New-Item -ItemType Directory -Path $storeBuild -Force | Out-Null
$stage = Join-Path $storeBuild ('stage-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage,(Join-Path $stage 'Assets'),(Join-Path $stage 'locales') -Force | Out-Null
try {
    foreach($name in @('MarkdownViewer.exe','index.html','math-renderer.js','document-format.js','inline-editor.js','workspace.js','outline.js','workspace.css','app-icon.ico','USER_GUIDE.md','사용법.txt')) { Copy-Item -LiteralPath (Join-Path $viewerBuild $name) -Destination $stage }
    Get-ChildItem -LiteralPath (Join-Path $project 'src\viewer\locales') -Filter '*.json' -File | Copy-Item -Destination (Join-Path $stage 'locales')
    Copy-Item -LiteralPath $manifest -Destination (Join-Path $stage 'AppxManifest.xml')
    Add-Type -AssemblyName System.Drawing
    $original = [Drawing.Image]::FromFile((Join-Path $project 'assets\app-icon-preview.png'))
    try {
        foreach($logo in @(@('StoreLogo',50),@('Square44x44Logo',44),@('Square150x150Logo',150))) {
            foreach($scale in @(100,200,400)) {
                $size=[int]($logo[1]*$scale/100)
                $suffix=if($scale -eq 100){''}else{'.scale-'+$scale}
                $target=Join-Path (Join-Path $stage 'Assets') ($logo[0]+$suffix+'.png')
                $bitmap=New-Object Drawing.Bitmap($size,$size,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
                $graphics=[Drawing.Graphics]::FromImage($bitmap)
                try {$graphics.Clear([Drawing.Color]::Transparent);$graphics.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;$graphics.DrawImage($original,0,0,$size,$size);$bitmap.Save($target,[Drawing.Imaging.ImageFormat]::Png)} finally {$graphics.Dispose();$bitmap.Dispose()}
            }
        }
    } finally {$original.Dispose()}
    & $compiler /nologo /target:exe "/out:$writer" (Join-Path $PSScriptRoot 'StorePackageWriter.cs')
    if($LASTEXITCODE -ne 0){throw 'Could not build the package writer.'}
    & $writer $stage $package
    if($LASTEXITCODE -ne 0){throw 'Windows could not create the package. See the error above.'}
    Write-Host "Unsigned Store package: $package"
} finally {
    $resolvedStage = [IO.Path]::GetFullPath($stage)
    $resolvedRoot = [IO.Path]::GetFullPath($storeBuild).TrimEnd('\') + '\'
    if($resolvedStage.StartsWith($resolvedRoot,[StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $resolvedStage)) { Remove-Item -LiteralPath $resolvedStage -Recurse -Force }
}
