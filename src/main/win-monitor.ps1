[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class WinMonitorNative {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
}
"@
[void][WinMonitorNative]::SetProcessDPIAware()

$fgHwnd = [WinMonitorNative]::GetForegroundWindow()
$fgPid = [uint32]0
$fgName = ""
$fgTitle = ""
$isFullscreen = $false

if ($fgHwnd -ne [IntPtr]::Zero) {
    [void][WinMonitorNative]::GetWindowThreadProcessId($fgHwnd, [ref]$fgPid)
    $fgSb = New-Object System.Text.StringBuilder 512
    [void][WinMonitorNative]::GetWindowText($fgHwnd, $fgSb, 512)
    $fgTitle = $fgSb.ToString()
    if ($fgPid -gt 0) {
        try {
            $fgProc = Get-Process -Id $fgPid -ErrorAction Stop
            $fgName = $fgProc.ProcessName
        } catch {}
    }

    $rect = New-Object WinMonitorNative+RECT
    if ([WinMonitorNative]::GetWindowRect($fgHwnd, [ref]$rect) -and -not [WinMonitorNative]::IsIconic($fgHwnd)) {
        $screen = [System.Windows.Forms.Screen]::FromHandle($fgHwnd)
        $bounds = $screen.Bounds
        $sb = New-Object System.Text.StringBuilder 256
        [void][WinMonitorNative]::GetWindowText($fgHwnd, $sb, 256)
        $title = $sb.ToString()

        $ignoreShell = @("explorer", "ShellExperienceHost", "SearchHost", "StartMenuExperienceHost", "TextInputHost", "electron")
        if ($ignoreShell -notcontains $fgName -and $title -ne "Program Manager") {
            # True fullscreen aligns with monitor Bounds (unlike maximized windows which have negative -8px DWM borders)
            if ($rect.Left -ge ($bounds.Left - 2) -and $rect.Top -ge ($bounds.Top - 2) -and $rect.Left -le ($bounds.Left + 2) -and $rect.Top -le ($bounds.Top + 2) -and $rect.Right -ge ($bounds.Right - 4) -and $rect.Bottom -ge ($bounds.Bottom - 4)) {
                $isFullscreen = $true
            }
        }
    }
}

$power = [System.Windows.Forms.SystemInformation]::PowerStatus
$hasBattery = ($power.BatteryChargeStatus -ne [System.Windows.Forms.BatteryChargeStatus]::NoSystemBattery)
$batteryPercent = if ($hasBattery) { [math]::Round($power.BatteryLifePercent * 100) } else { 100 }
$charging = ($power.PowerLineStatus -eq [System.Windows.Forms.PowerLineStatus]::Online)

$skipProcs = @(
    "explorer", "TextInputHost", "ApplicationFrameHost", "ShellExperienceHost",
    "SystemSettings", "SearchHost", "StartMenuExperienceHost", "electron",
    "kirby-island", "pwsh", "powershell", "conhost", "cmd", "WindowsTerminal"
)

$procs = Get-Process | Where-Object {
    $_.MainWindowHandle -ne [IntPtr]::Zero -and
    -not [string]::IsNullOrWhiteSpace($_.MainWindowTitle) -and
    ($skipProcs -notcontains $_.ProcessName)
} | ForEach-Object {
    $cpu = 0
    try { $cpu = [math]::Round($_.CPU, 1) } catch {}
    [PSCustomObject]@{
        pid = $_.Id
        name = $_.ProcessName
        title = $_.MainWindowTitle
        ramMb = [math]::Round($_.WorkingSet64 / 1MB)
        cpuSec = $cpu
    }
}

$result = [PSCustomObject]@{
    foregroundPid = [int]$fgPid
    foregroundName = $fgName
    foregroundTitle = $fgTitle
    isFullscreen = $isFullscreen
    battery = [PSCustomObject]@{
        hasBattery = $hasBattery
        percent = $batteryPercent
        charging = $charging
    }
    processes = @($procs)
}

$result | ConvertTo-Json -Depth 4 -Compress
