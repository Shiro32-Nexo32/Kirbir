param(
    [Parameter(Mandatory=$true)]
    [string]$TargetsJson
)

Add-Type @"
using System;
using System.Runtime.InteropServices;

public class WinFocusNative {
    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);
}
"@

$items = $TargetsJson | ConvertFrom-Json
if (-not ($items -is [System.Array])) { $items = @($items) }

$allProcs = Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }

foreach ($item in $items) {
    $name = [string]$item.name
    $path = [string]$item.target
    $clean = ($name -replace '\.exe$','')

    # 1. Check if already open -> bring to foreground!
    $running = $allProcs | Where-Object {
        $_.ProcessName -ieq $clean -or
        $_.ProcessName -ilike "*$clean*" -or
        $_.MainWindowTitle -ilike "*$clean*"
    } | Select-Object -First 1

    if ($running) {
        $hwnd = $running.MainWindowHandle
        if ([WinFocusNative]::IsIconic($hwnd)) {
            [void][WinFocusNative]::ShowWindow($hwnd, 9) # SW_RESTORE
        }
        [void][WinFocusNative]::SetForegroundWindow($hwnd)
        continue
    }

    # 2. Otherwise launch immediately
    if ($path -and (Test-Path $path)) {
        Start-Process -FilePath $path
    } elseif ($name) {
        try { Start-Process -FilePath $name } catch {}
    }
}
