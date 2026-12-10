param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("list", "focus", "move")]
    [string]$Action,
    [int]$TargetPid = 0,
    [int]$Hwnd = 0,
    [int]$MonitorIndex = 0
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class WinCtrlNative {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
}
"@

if ($Action -eq "list") {
    $results = New-Object System.Collections.Generic.List[object]
    $skip = @("TextInputHost", "ApplicationFrameHost", "ShellExperienceHost", "SystemSettings", "SearchHost", "StartMenuExperienceHost", "electron", "kirby-island")
    $cb = [WinCtrlNative+EnumWindowsProc]{
        param($hWnd, $lParam)
        if (-not [WinCtrlNative]::IsWindowVisible($hWnd)) { return $true }
        $sb = New-Object System.Text.StringBuilder 256
        [void][WinCtrlNative]::GetWindowText($hWnd, $sb, 256)
        $title = $sb.ToString().Trim()
        if ([string]::IsNullOrWhiteSpace($title) -or $title -eq "Program Manager") { return $true }
        $wpid = [uint32]0
        [void][WinCtrlNative]::GetWindowThreadProcessId($hWnd, [ref]$wpid)
        try {
            $p = Get-Process -Id $wpid -ErrorAction Stop
            if ($skip -notcontains $p.ProcessName) {
                $results.Add([PSCustomObject]@{
                    hwnd = $hWnd.ToInt64()
                    pid = [int]$wpid
                    name = $p.ProcessName
                    title = $title
                })
            }
        } catch {}
        return $true
    }
    [void][WinCtrlNative]::EnumWindows($cb, [IntPtr]::Zero)
    $results | ConvertTo-Json -Compress
}
elseif ($Action -eq "focus" -and $Hwnd -ne 0) {
    $ptr = [IntPtr]::new($Hwnd)
    [void][WinCtrlNative]::ShowWindow($ptr, 9)
    [void][WinCtrlNative]::SetForegroundWindow($ptr)
}
elseif ($Action -eq "move" -and $Hwnd -ne 0) {
    $screens = [System.Windows.Forms.Screen]::AllScreens
    if ($MonitorIndex -ge 0 -and $MonitorIndex -lt $screens.Length) {
        $area = $screens[$MonitorIndex].WorkingArea
        $ptr = [IntPtr]::new($Hwnd)
        [void][WinCtrlNative]::ShowWindow($ptr, 9) # SW_RESTORE first so it can move
        [void][WinCtrlNative]::MoveWindow($ptr, $area.X + 40, $area.Y + 40, [math]::Min(1280, $area.Width - 80), [math]::Min(820, $area.Height - 80), $true)
        [void][WinCtrlNative]::ShowWindow($ptr, 3) # SW_MAXIMIZE on target screen
        [void][WinCtrlNative]::SetForegroundWindow($ptr)
    }
}
