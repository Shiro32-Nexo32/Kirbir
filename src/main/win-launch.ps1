param(
    [Parameter(Mandatory=$true)]
    [string]$TargetsJson
)

$ErrorActionPreference = 'SilentlyContinue'
$items = $TargetsJson | ConvertFrom-Json
if (-not ($items -is [System.Array])) { $items = @($items) }

$ws = New-Object -ComObject WScript.Shell
$allProcs = Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }

foreach ($item in $items) {
    $name = [string]$item.name
    $procKey = ([string]$item.process -replace '\.exe$','')
    $path = [string]$item.target
    if (-not $procKey) { $procKey = ($name -replace '\.exe$','') }

    $running = $allProcs | Where-Object {
        $_.ProcessName -ieq $procKey -or
        $_.ProcessName -ieq ($name -replace '\.exe$','') -or
        $_.MainWindowTitle -ilike "*$name*"
    } | Select-Object -First 1

    if ($running) {
        [void]$ws.AppActivate($running.Id)
        continue
    }

    if ($path -and $path.StartsWith('shell:AppsFolder\')) {
        Start-Process -FilePath "explorer.exe" -ArgumentList $path
    } elseif ($path -and (Test-Path $path)) {
        Start-Process -FilePath $path
    } elseif ($name) {
        Start-Process -FilePath $name
    }
}
