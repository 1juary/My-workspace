param(
    [string]$Browser = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    [switch]$Mobile,
    [switch]$NoStore,
    [ValidateSet("Admin","Editor","Viewer")][string]$Team
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$local = Join-Path $root '.local'
New-Item -ItemType Directory -Force $local | Out-Null
$temporary = Join-Path $local ('workbench-test-' + [guid]::NewGuid() + '.html')
$profile = Join-Path ([IO.Path]::GetTempPath()) ('pm-workbench-test-' + [guid]::NewGuid())
try {
    $injection = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'workbench-browser.js')
    if ($Team) { $injection = "window.testRole='$Team';" + (Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'team-browser.js')) }
    if ($NoStore) { $injection = "window.testNoStore=true;" + $injection }
    if ($Mobile) { $injection = "window.__testNarrow = true;`n" + $injection }
    $html = (Get-Content -Raw -Encoding UTF8 (Join-Path $root 'index.html')).Replace('<head>', '<head><base href="../">')
    $html = $html.Replace('</body>', "<script>$injection</script></body>")
    [System.IO.File]::WriteAllText($temporary, $html, [System.Text.UTF8Encoding]::new($false))
    $url = ([uri]$temporary).AbsoluteUri
    if ($Team -and $Team -ne 'Admin') { $url += '?team#records' }
    [string[]]$viewport = if ($Mobile) { '--window-size=500,844', '--force-device-scale-factor=1.25' } else { '--window-size=1280,900' }
    $result = & $Browser --headless --disable-gpu --no-first-run --allow-file-access-from-files "--user-data-dir=$profile" --dump-dom --virtual-time-budget=90000 @viewport $url |
        Select-String '<output id="workbench-check">'
    if (!$result -or $result.Line -notmatch '>PASS ') { throw "Browser verification failed: $result" }
    Write-Output $result.Line
} finally {
    if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary }
    if (Test-Path -LiteralPath $profile) {
        $resolved = (Resolve-Path -LiteralPath $profile).ProviderPath
        if ([IO.Path]::GetDirectoryName($resolved) -eq [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') -and
            [IO.Path]::GetFileName($resolved) -like 'pm-workbench-test-*') {
            Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
}
