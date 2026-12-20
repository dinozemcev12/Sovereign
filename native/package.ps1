param(
    [string]$Destination = (Join-Path $PSScriptRoot 'target/portable'),
    [switch]$IncludeTiles
)

$ErrorActionPreference = 'Stop'
$nativeRoot = $PSScriptRoot
$repositoryRoot = Split-Path -Parent $nativeRoot
$destinationRoot = [System.IO.Path]::GetFullPath($Destination)

Push-Location $nativeRoot
try {
    cargo build --release --offline
    if ($LASTEXITCODE -ne 0) { throw 'Cargo build failed.' }
} finally {
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $destinationRoot | Out-Null
Copy-Item -LiteralPath (Join-Path $nativeRoot 'target/release/sovereign-native.exe') -Destination $destinationRoot -Force
Copy-Item -LiteralPath (Join-Path $nativeRoot 'README.md') -Destination $destinationRoot -Force
$assetDestination = Join-Path $destinationRoot 'assets'
New-Item -ItemType Directory -Force -Path $assetDestination | Out-Null
Copy-Item -LiteralPath (Join-Path $nativeRoot 'assets/base.jpg') -Destination $assetDestination -Force
foreach ($name in @('leaders', 'flags')) {
    $target = Join-Path $assetDestination $name
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $nativeRoot "assets/$name") -File |
        Copy-Item -Destination $target -Force
}
if ($IncludeTiles) {
    $tileTarget = Join-Path $destinationRoot 'tiles'
    New-Item -ItemType Directory -Force -Path $tileTarget | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $repositoryRoot 'tiles') |
        Copy-Item -Destination $tileTarget -Recurse -Force
}
Write-Output "Portable build: $destinationRoot"
