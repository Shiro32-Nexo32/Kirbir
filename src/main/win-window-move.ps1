param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("list", "focus", "back", "move")]
    [string]$Action,
    [int]$TargetPid = 0,
    [int]$Hwnd = 0,
    [int]$MonitorIndex = 0
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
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
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
}
"@

if ($Action -eq "list") {
    $fg = [WinCtrlNative]::GetForegroundWindow().ToInt64()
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
                $h = $hWnd.ToInt64()
                $results.Add([PSCustomObject]@{
                    hwnd = $h
                    pid = [int]$wpid
                    name = $p.ProcessName
                    title = $title
                    isForeground = ($h -eq $fg)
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
elseif ($Action -eq "back" -and $Hwnd -ne 0) {
    $ptr = [IntPtr]::new($Hwnd)
    # HWND_BOTTOM = 1, SWP_NOSIZE(1) | SWP_NOMOVE(2) | SWP_NOACTIVATE(16) = 0x0013
    [void][WinCtrlNative]::SetWindowPos($ptr, [IntPtr]::new(1), 0, 0, 0, 0, 0x0013)
}
elseif ($Action -eq "move" -and $Hwnd -ne 0) {
    $screens = [System.Windows.Forms.Screen]::AllScreens
    if ($MonitorIndex -ge 0 -and $MonitorIndex -lt $screens.Length) {
        $area = $screens[$MonitorIndex].WorkingArea
        $ptr = [IntPtr]::new($Hwnd)
        [void][WinCtrlNative]::ShowWindow($ptr, 9)
        [void][WinCtrlNative]::MoveWindow($ptr, $area.X + 40, $area.Y + 40, [math]::Min(1280, $area.Width - 80), [math]::Min(820, $area.Height - 80), $true)
        [void][WinCtrlNative]::ShowWindow($ptr, 3)
        [void][WinCtrlNative]::SetForegroundWindow($ptr)
    }
}
