param([string]$ViewerOutput)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
if ($ViewerOutput) { $ViewerOutput = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($ViewerOutput) }
Push-Location $project
try {
    & (Join-Path $PSScriptRoot 'build.ps1') -ViewerOutput $ViewerOutput
    $compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    & $compiler /nologo /target:exe /out:build\DocumentStoreTests.exe src\viewer\DocumentStore.cs tests\DocumentStoreTests.cs
    if($LASTEXITCODE -ne 0){throw 'Test compilation failed.'}
    & ./build/DocumentStoreTests.exe
    if($LASTEXITCODE -ne 0){throw 'Document store tests failed.'}
    node --check src/viewer/workspace.js
    if($LASTEXITCODE -ne 0){throw 'Workspace syntax check failed.'}
    node --check src/viewer/document-format.js
    if($LASTEXITCODE -ne 0){throw 'Document format syntax check failed.'}
    node --check src/viewer/inline-editor.js
    if($LASTEXITCODE -ne 0){throw 'Inline editor syntax check failed.'}
    node tests/renderer.test.cjs
    if($LASTEXITCODE -ne 0){throw 'Renderer tests failed.'}
    if ($ViewerOutput) {
        node tests/workspace.integration.cjs (Join-Path $ViewerOutput 'MarkdownViewer.exe')
    } else {
        node tests/workspace.integration.cjs
    }
    if($LASTEXITCODE -ne 0){throw 'Workspace integration tests failed.'}
    git diff --check
    if($LASTEXITCODE -ne 0){throw 'Whitespace validation failed.'}
} finally {Pop-Location}
