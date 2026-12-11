param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("sendkey", "type", "mouse_move", "mouse_click", "mouse_scroll")]
    [string]$Action,
    [string]$Key = "",
    [string]$Text = "",
    [bool]$PressEnter = $false,
    [int]$Dx = 0,
    [int]$Dy = 0,
    [string]$Button = "left",
    [int]$Delta = 0
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;

public class InputNative {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
}
"@

if ($Action -eq "sendkey") {
    $map = @{
        "f" = "f"
        "k" = "k"
        "j" = "j"
        "l" = "l"
        "m" = "m"
        "c" = "c"
        "b" = "b"
        "w" = "w"
        "f5" = "{F5}"
        "shift_f5" = "+{F5}"
        "space" = " "
        "enter" = "{ENTER}"
        "escape" = "{ESC}"
        "tab" = "{TAB}"
        "up" = "{UP}"
        "down" = "{DOWN}"
        "left" = "{LEFT}"
        "right" = "{RIGHT}"
        "pgup" = "{PGUP}"
        "pgdn" = "{PGDN}"
        "alt_left" = "%{LEFT}"
        "alt_right" = "%{RIGHT}"
        "ctrl_w" = "^w"
        "ctrl_t" = "^t"
        "ctrl_r" = "^r"
        "ctrl_tab" = "^{TAB}"
    }
    if ($map.ContainsKey($Key)) {
        [System.Windows.Forms.SendKeys]::SendWait($map[$Key])
    }
}
elseif ($Action -eq "type") {
    if (-not [string]::IsNullOrEmpty($Text)) {
        Set-Clipboard -Value $Text
        [System.Windows.Forms.SendKeys]::SendWait("^v")
    }
    if ($PressEnter) {
        Start-Sleep -Milliseconds 60
        [System.Windows.Forms.SendKeys]::SendWait("{ENTER}")
    }
}
elseif ($Action -eq "mouse_move") {
    $pt = New-Object InputNative+POINT
    [void][InputNative]::GetCursorPos([ref]$pt)
    [void][InputNative]::SetCursorPos($pt.X + $Dx, $pt.Y + $Dy)
}
elseif ($Action -eq "mouse_click") {
    if ($Button -eq "right") {
        [InputNative]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero)
        [InputNative]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
    } elseif ($Button -eq "double") {
        [InputNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
        [InputNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 50
        [InputNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
        [InputNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    } else {
        [InputNative]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)
        [InputNative]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    }
}
elseif ($Action -eq "mouse_scroll") {
    [InputNative]::mouse_event(0x0800, 0, 0, $Delta, [UIntPtr]::Zero)
}
