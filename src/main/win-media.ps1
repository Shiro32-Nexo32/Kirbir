$ErrorActionPreference = 'SilentlyContinue'
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]

    function Await-WinRT($WinRtTask, $ResultType) {
        $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
        $netTask = $asTask.Invoke($null, @($WinRtTask))
        $netTask.Wait(-1) | Out-Null
        return $netTask.Result
    }

    [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
    $mgr = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    if ($mgr) {
        $sessions = $mgr.GetSessions()
        $target = $null
        foreach ($s in $sessions) {
            if ($s.SourceAppUserModelId -match 'Spotify') {
                $target = $s
                break
            }
        }
        if (-not $target) { $target = $mgr.GetCurrentSession() }
        if ($target) {
            $info = Await-WinRT ($target.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
            if ($info -and $info.Title) {
                $artist = if ($info.Artist) { "$($info.Artist) - " } else { "" }
                Write-Output "$artist$($info.Title)"
                exit 0
            }
        }
    }
} catch {}

# Fallback: Spotify MainWindowTitle
$p = Get-Process -Name 'Spotify' -ErrorAction SilentlyContinue | Where-Object {
    $_.MainWindowTitle -ne '' -and $_.MainWindowTitle -ne 'Spotify' -and $_.MainWindowTitle -ne 'Spotify Free' -and $_.MainWindowTitle -ne 'Spotify Premium'
} | Select-Object -First 1
if ($p) {
    Write-Output $p.MainWindowTitle
}
