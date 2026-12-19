# Verified, retried media tool staging shared by local Windows and CI builds.
param([Parameter(Mandatory=$true)][string]$Destination,
      [Parameter(Mandatory=$true)][string]$Cache)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $Destination, $Cache | Out-Null
function Retry([scriptblock]$Action, [string]$Label) {
    for ($attempt=1; $attempt -le 6; $attempt++) {
        try { return & $Action } catch {
            if ($attempt -eq 6) { throw }
            $delay = [Math]::Min(30, [Math]::Pow(2, $attempt))
            Write-Warning "$Label failed (attempt $attempt/6); retrying in $delay seconds: $_"
            Start-Sleep -Seconds $delay
        }
    }
}
function Fetch-Verified([string]$Url, [string]$Name, [string]$Hash, [switch]$CacheOnly) {
    $target = Join-Path $Cache $Name
    if ($Hash -notmatch '^[0-9a-fA-F]{64}$') { throw "Missing SHA-256 for $Name" }
    if (-not (Test-Path $target) -or (Get-FileHash $target -Algorithm SHA256).Hash -ne $Hash) {
        Retry {
            $tmp = "$target.download"
            try {
                Invoke-WebRequest -Uri $Url -OutFile $tmp -UseBasicParsing -TimeoutSec 180
                if ((Get-FileHash $tmp -Algorithm SHA256).Hash -ne $Hash) { throw "Checksum mismatch for $Name" }
                Move-Item -Force $tmp $target
            } finally { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
        } "Download $Name"
    }
    if (-not $CacheOnly) { Copy-Item -Force $target (Join-Path $Destination $Name) }
}
$release = Retry { Invoke-RestMethod 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest' -Headers @{'User-Agent'='MediaLabDownloader-build'} -TimeoutSec 60 } 'yt-dlp release metadata'
$asset = $release.assets | Where-Object name -eq 'yt-dlp.exe' | Select-Object -First 1
$folder = $release.assets | Where-Object name -eq 'yt-dlp_win.zip' | Select-Object -First 1
$sums = $release.assets | Where-Object name -eq 'SHA2-256SUMS' | Select-Object -First 1
if (-not $asset -or -not $sums) { throw 'yt-dlp.exe or its published checksums unavailable' }
$sumsFile = Join-Path $Cache 'yt-dlp-SHA2-256SUMS.txt'
Retry { Invoke-WebRequest -Uri $sums.browser_download_url -OutFile $sumsFile -UseBasicParsing -TimeoutSec 60 } 'yt-dlp checksums'
$sumLines = Get-Content -LiteralPath $sumsFile -Encoding UTF8
function Sum-For([string]$Name, $AssetObj = $null) {
    $pat = '^\s*([0-9a-fA-F]{64})\s+\*?(?:\./)?' + [regex]::Escape($Name) + '\s*$'
    foreach ($line in $sumLines) {
        $clean = $line.Trim().TrimStart([char]0xFEFF)
        $m = [regex]::Match($clean, $pat, [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
        if ($m.Success) { return $m.Groups[1].Value.ToLowerInvariant() }
    }
    if ($AssetObj -and $AssetObj.digest -and ($AssetObj.digest -match '^sha256:([0-9a-fA-F]{64})$')) {
        return $Matches[1].ToLowerInvariant()
    }
    throw "Missing published checksum for $Name"
}
Fetch-Verified $asset.browser_download_url 'yt-dlp.exe' (Sum-For 'yt-dlp.exe' $asset)
# Folder build starts immediately without PyInstaller extracting on every request.
if ($folder) {
    $hash = Sum-For 'yt-dlp_win.zip' $folder
    Fetch-Verified $folder.browser_download_url 'yt-dlp_win.zip' $hash -CacheOnly
    $root = Join-Path $Destination 'yt-dlp-dir'
    $version = $hash.Substring(0,16)
    $dir = Join-Path $root $version
    New-Item -ItemType Directory -Force $root | Out-Null
    if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
    Expand-Archive -LiteralPath (Join-Path $Cache 'yt-dlp_win.zip') -DestinationPath $dir -Force
    if (-not (Test-Path "$dir\yt-dlp.exe") -or -not (Test-Path "$dir\_internal")) { throw 'Unexpected folder build structure' }
    & "$dir\yt-dlp.exe" --version
    if ($LASTEXITCODE -ne 0) { throw 'yt-dlp folder build failed smoke test' }
    Set-Content -Path "$root\current.txt" -Value $version -Encoding ascii
}
$qjsVersion = 'v0.18.0'
$qjsHash = 'ff03398d74ea6e6bd3a8e58058f7003225abcac229d7d57775b7aaae812a49c7'
Fetch-Verified "https://github.com/quickjs-ng/quickjs/releases/download/$qjsVersion/qjs-windows-x86_64.exe" 'qjs.exe' $qjsHash
$license = Join-Path $Cache 'quickjs-LICENSE.txt'
if (-not (Test-Path $license)) {
    Retry { Invoke-WebRequest "https://raw.githubusercontent.com/quickjs-ng/quickjs/$qjsVersion/LICENSE" -OutFile "$license.download" -UseBasicParsing -TimeoutSec 60; Move-Item -Force "$license.download" $license } 'QuickJS license'
}
Copy-Item -Force $license $Destination
& (Join-Path $Destination 'yt-dlp.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'yt-dlp smoke test failed' }
& (Join-Path $Destination 'qjs.exe') -e 'print(1 + 1)'
if ($LASTEXITCODE -ne 0) { throw 'QuickJS smoke test failed' }
