[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$apps = @{}
$ws = New-Object -ComObject WScript.Shell

$roots = @(
    "$env:APPDATA\Microsoft\Windows\Start Menu\Programs",
    "C:\ProgramData\Microsoft\Windows\Start Menu\Programs"
)

foreach ($root in $roots) {
    if (Test-Path $root) {
        Get-ChildItem -Path $root -Filter "*.lnk" -Recurse | ForEach-Object {
            $name = $_.BaseName
            if ($name -notmatch 'Uninstall|Desinstalar|Readme|Help|Manual|Website|Update') {
                if (-not $apps.ContainsKey($name.ToLower())) {
                    $procName = $name
                    $exePath = ""
                    try {
                        $sc = $ws.CreateShortcut($_.FullName)
                        if ($sc.TargetPath) {
                            $exePath = $sc.TargetPath
                            $procName = [System.IO.Path]::GetFileNameWithoutExtension($sc.TargetPath)
                        }
                    } catch {}
                    $apps[$name.ToLower()] = [PSCustomObject]@{
                        name = $name
                        target = $_.FullName
                        exePath = $exePath
                        process = $procName
                    }
                }
            }
        }
    }
}

if (Test-Path "$env:LOCALAPPDATA\Programs") {
    Get-ChildItem -Path "$env:LOCALAPPDATA\Programs" -Filter "*.exe" -Depth 2 | ForEach-Object {
        $name = $_.BaseName
        if ($name -notmatch 'unins|update|helper|crash|elevate') {
            if (-not $apps.ContainsKey($name.ToLower())) {
                $apps[$name.ToLower()] = [PSCustomObject]@{
                    name = $name
                    target = $_.FullName
                    exePath = $_.FullName
                    process = $name
                }
            }
        }
    }
}

Get-StartApps | ForEach-Object {
    $name = $_.Name
    $appId = $_.AppID
    if ($name -and $name -notmatch 'Uninstall|Desinstalar|Readme|Help|Manual') {
        if (-not $apps.ContainsKey($name.ToLower())) {
            $apps[$name.ToLower()] = [PSCustomObject]@{
                name = $name
                target = "shell:AppsFolder\$appId"
                process = $name
            }
        }
    }
}

Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.ProcessName -ne 'electron' } | ForEach-Object {
    $pname = $_.ProcessName
    if (-not $apps.ContainsKey($pname.ToLower())) {
        $apps[$pname.ToLower()] = [PSCustomObject]@{
            name = $pname
            target = $pname
            process = $pname
        }
    }
}

$apps.Values | Sort-Object name | ConvertTo-Json -Compress
