param(
    [string]$LastTitle = ""
)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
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
    [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null

    $mgr = Await-WinRT ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    if ($mgr) {
        $sessions = $mgr.GetSessions()
        $target = $null
        foreach ($s in $sessions) {
            if ($s.SourceAppUserModelId -match 'Spotify') { $target = $s; break }
        }
        if (-not $target) { $target = $mgr.GetCurrentSession() }
        if ($target) {
            $info = Await-WinRT ($target.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
            if ($info -and $info.Title) {
                $playback = $target.GetPlaybackInfo()
                $isPlaying = ($playback -and $playback.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing)
                $tl = $target.GetTimelineProperties()
                $posSec = if ($tl) { [int][math]::Floor($tl.Position.TotalSeconds) } else { 0 }
                $durSec = if ($tl) { [int][math]::Floor($tl.EndTime.TotalSeconds) } else { 0 }

                $thumbB64 = ""
                if ($LastTitle -ne "" -and $info.Title -eq $LastTitle) {
                    $thumbB64 = "__KEEP__"
                } elseif ($info.Thumbnail) {
                    try {
                        $stream = Await-WinRT ($info.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
                        if ($stream -and $stream.Size -gt 0 -and $stream.Size -lt 1500000) {
                            $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
                            $loaded = Await-WinRT ($reader.LoadAsync([uint32]$stream.Size)) ([uint32])
                            $bytes = New-Object byte[] $loaded
                            $reader.ReadBytes($bytes)
                            $thumbB64 = "data:image/jpeg;base64," + [Convert]::ToBase64String($bytes)
                            $reader.Dispose()
                            $stream.Dispose()
                        }
                    } catch {}
                }

                [PSCustomObject]@{
                    title = $info.Title
                    artist = $info.Artist
                    isPlaying = $isPlaying
                    posSec = $posSec
                    durSec = $durSec
                    thumbnail = $thumbB64
                    isSpotify = ($target.SourceAppUserModelId -match 'Spotify')
                } | ConvertTo-Json -Compress
                exit 0
            }
        }
    }
} catch {}

# Fallback
$p = Get-Process -Name 'Spotify' -ErrorAction SilentlyContinue | Where-Object {
    $_.MainWindowTitle -ne '' -and $_.MainWindowTitle -ne 'Spotify' -and $_.MainWindowTitle -ne 'Spotify Free' -and $_.MainWindowTitle -ne 'Spotify Premium'
} | Select-Object -First 1
if ($p) {
    $parts = $p.MainWindowTitle -split ' - ', 2
    [PSCustomObject]@{
        title = if ($parts.Count -eq 2) { $parts[1] } else { $p.MainWindowTitle }
        artist = if ($parts.Count -eq 2) { $parts[0] } else { 'Spotify' }
        isPlaying = $true
        posSec = 0
        durSec = 0
        thumbnail = ""
        isSpotify = $true
    } | ConvertTo-Json -Compress
}
