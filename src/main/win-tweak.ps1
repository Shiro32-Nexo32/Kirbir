param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("get", "set", "restart_explorer")]
    [string]$Action,
    [string]$PayloadJson = "{}"
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'

Add-Type -Language CSharp @"
using System;
using System.Runtime.InteropServices;

public class WinTweakNative {
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
    public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SystemParametersInfo(uint uiAction, uint uiParam, IntPtr pvParam, uint fWinIni);

    [DllImport("shell32.dll")]
    public static extern void SHChangeNotify(int wEventId, int uFlags, IntPtr dwItem1, IntPtr dwItem2);

    [DllImport("user32.dll")]
    public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

    [DllImport("user32.dll")]
    public static extern IntPtr FindWindowEx(IntPtr hwndParent, IntPtr hwndChildAfter, string lpszClass, string lpszWindow);

    [DllImport("user32.dll")]
    public static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    public struct APPBARDATA {
        public int cbSize;
        public IntPtr hWnd;
        public int uCallbackMessage;
        public int uEdge;
        public int left, top, right, bottom;
        public IntPtr lParam;
    }

    [DllImport("shell32.dll")]
    public static extern uint SHAppBarMessage(uint dwMessage, ref APPBARDATA pData);

    public static void BroadcastSettingChange(string area) {
        UIntPtr res;
        SendMessageTimeout((IntPtr)0xffff, 0x001A, UIntPtr.Zero, area, 0x0002, 400, out res);
    }

    public static void ToggleDesktopIconsRefresh() {
        SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero);
        IntPtr progman = FindWindow("Progman", null);
        IntPtr defView = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
        if (defView == IntPtr.Zero) {
            IntPtr worker = IntPtr.Zero;
            while ((worker = FindWindowEx(IntPtr.Zero, worker, "WorkerW", null)) != IntPtr.Zero) {
                defView = FindWindowEx(worker, IntPtr.Zero, "SHELLDLL_DefView", null);
                if (defView != IntPtr.Zero) break;
            }
        }
        if (defView != IntPtr.Zero) {
            SendMessage(defView, 0x0111, (IntPtr)0x7402, IntPtr.Zero);
        }
    }

    public static void SetTaskbarAutoHide(bool autoHide) {
        APPBARDATA abd = new APPBARDATA();
        abd.cbSize = Marshal.SizeOf(typeof(APPBARDATA));
        abd.hWnd = FindWindow("Shell_TrayWnd", null);
        if (abd.hWnd != IntPtr.Zero) {
            abd.lParam = (IntPtr)(autoHide ? 1 : 0); // ABS_AUTOHIDE = 1, ABS_ALWAYSONTOP = 0
            SHAppBarMessage(0x0000000A, ref abd); // ABM_SETSTATE
        }
    }

    public static void SetWindowAnimations(bool enabled) {
        // SPI_SETCLIENTAREAANIMATION = 0x1043, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE = 3
        SystemParametersInfo(0x1043, 0, enabled ? (IntPtr)1 : IntPtr.Zero, 3);
    }
}
"@

function Get-RegVal($path, $name, $default) {
    try {
        $v = Get-ItemProperty -Path $path -Name $name -ErrorAction Stop
        if ($null -ne $v.$name) { return $v.$name }
    } catch {}
    return $default
}

function Set-RegDword($path, $name, $val) {
    if (-not (Test-Path $path)) { New-Item -Path $path -Force | Out-Null }
    Set-ItemProperty -Path $path -Name $name -Value ([int]$val) -Type DWord -Force | Out-Null
}

function Get-CurrentState {
    $pers = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
    $adv  = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced'
    $srch = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Search'
    $winM = 'HKCU:\Control Panel\Desktop\WindowMetrics'
    $stuck = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StuckRects3'

    $sysLight  = [int](Get-RegVal $pers 'SystemUsesLightTheme' 0)
    $appLight  = [int](Get-RegVal $pers 'AppsUseLightTheme' 0)
    $transp    = [int](Get-RegVal $pers 'EnableTransparency' 1)
    $minAnim   = [string](Get-RegVal $winM 'MinAnimate' '1')
    $tbAlign   = [int](Get-RegVal $adv 'TaskbarAl' 1)
    $tbSearch  = [int](Get-RegVal $srch 'SearchboxTaskbarMode' 1)
    $tbWidgets = [int](Get-RegVal $adv 'TaskbarDa' 1)
    $tbTaskVw  = [int](Get-RegVal $adv 'ShowTaskViewButton' 1)
    $tbSecs    = [int](Get-RegVal $adv 'ShowSecondsInSystemClock' 0)
    $hideIcons = [int](Get-RegVal $adv 'HideIcons' 0)
    $hideExt   = [int](Get-RegVal $adv 'HideFileExt' 1)
    $hiddenF   = [int](Get-RegVal $adv 'Hidden' 2)

    $autoHide = $false
    try {
        $sr = (Get-ItemProperty -Path $stuck -Name 'Settings' -ErrorAction Stop).Settings
        if ($sr -and $sr.Length -gt 8) { $autoHide = (($sr[8] -band 1) -eq 1) }
    } catch {}

    $classicMenu = Test-Path 'HKCU:\Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32'

    return [PSCustomObject]@{
        darkSystem = ($sysLight -eq 0)
        darkApps = ($appLight -eq 0)
        transparency = ($transp -eq 1)
        animations = ($minAnim -ne '0')
        taskbarAutoHide = $autoHide
        taskbarAlign = $tbAlign
        taskbarSearch = $tbSearch
        taskbarWidgets = ($tbWidgets -ne 0)
        taskbarTaskView = ($tbTaskVw -ne 0)
        taskbarSeconds = ($tbSecs -ne 0)
        desktopIcons = ($hideIcons -eq 0)
        classicContextMenu = $classicMenu
        fileExtensions = ($hideExt -eq 0)
        hiddenFiles = ($hiddenF -eq 1)
    }
}

if ($Action -eq "get") {
    Get-CurrentState | ConvertTo-Json -Compress
    exit 0
}

if ($Action -eq "restart_explorer") {
    Stop-Process -Name explorer -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 350
    Start-Process explorer.exe
    Get-CurrentState | ConvertTo-Json -Compress
    exit 0
}

if ($Action -eq "set") {
    $p = $PayloadJson | ConvertFrom-Json
    $pers = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
    $adv  = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced'
    $srch = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Search'
    $winM = 'HKCU:\Control Panel\Desktop\WindowMetrics'
    $dwm  = 'HKCU:\Software\Microsoft\Windows\DWM'

    $broadcastPolicy = $false
    $broadcastTheme = $false
    $refreshShell = $false

    if ($null -ne $p.darkSystem) {
        Set-RegDword $pers 'SystemUsesLightTheme' $(if ($p.darkSystem) { 0 } else { 1 })
        $broadcastTheme = $true
    }
    if ($null -ne $p.darkApps) {
        Set-RegDword $pers 'AppsUseLightTheme' $(if ($p.darkApps) { 0 } else { 1 })
        $broadcastTheme = $true
    }
    if ($null -ne $p.transparency) {
        Set-RegDword $pers 'EnableTransparency' $(if ($p.transparency) { 1 } else { 0 })
        $broadcastTheme = $true
    }
    if ($null -ne $p.animations) {
        if (-not (Test-Path $winM)) { New-Item -Path $winM -Force | Out-Null }
        Set-ItemProperty -Path $winM -Name 'MinAnimate' -Value $(if ($p.animations) { '1' } else { '0' }) -Type String -Force | Out-Null
        [WinTweakNative]::SetWindowAnimations([bool]$p.animations)
    }
    if ($null -ne $p.accentHex -and $p.accentHex -match '^#[0-9a-fA-F]{6}$') {
        $hex = $p.accentHex.Substring(1)
        $r = [Convert]::ToInt32($hex.Substring(0,2), 16)
        $g = [Convert]::ToInt32($hex.Substring(2,2), 16)
        $b = [Convert]::ToInt32($hex.Substring(4,2), 16)
        # Windows AccentColor is ABGR
        $abgr = [uint32]((0xFF -shl 24) -bor ($b -shl 16) -bor ($g -shl 8) -bor $r)
        if (-not (Test-Path $dwm)) { New-Item -Path $dwm -Force | Out-Null }
        Set-ItemProperty -Path $dwm -Name 'AccentColor' -Value ([int][BitConverter]::ToInt32([BitConverter]::GetBytes($abgr), 0)) -Type DWord -Force | Out-Null
        Set-RegDword $dwm 'ColorPrevalence' 1
        $broadcastTheme = $true
    }
    if ($null -ne $p.taskbarAutoHide) {
        [WinTweakNative]::SetTaskbarAutoHide([bool]$p.taskbarAutoHide)
    }
    if ($null -ne $p.taskbarAlign) {
        Set-RegDword $adv 'TaskbarAl' ([int]$p.taskbarAlign)
        $broadcastPolicy = $true
    }
    if ($null -ne $p.taskbarSearch) {
        Set-RegDword $srch 'SearchboxTaskbarMode' ([int]$p.taskbarSearch)
        $broadcastPolicy = $true
    }
    if ($null -ne $p.taskbarWidgets) {
        Set-RegDword $adv 'TaskbarDa' $(if ($p.taskbarWidgets) { 1 } else { 0 })
        $broadcastPolicy = $true
    }
    if ($null -ne $p.taskbarTaskView) {
        Set-RegDword $adv 'ShowTaskViewButton' $(if ($p.taskbarTaskView) { 1 } else { 0 })
        $broadcastPolicy = $true
    }
    if ($null -ne $p.taskbarSeconds) {
        Set-RegDword $adv 'ShowSecondsInSystemClock' $(if ($p.taskbarSeconds) { 1 } else { 0 })
        $broadcastPolicy = $true
    }
    if ($null -ne $p.desktopIcons) {
        $curHide = [int](Get-RegVal $adv 'HideIcons' 0)
        $wantHide = if ($p.desktopIcons) { 0 } else { 1 }
        Set-RegDword $adv 'HideIcons' $wantHide
        if ($curHide -ne $wantHide) {
            [WinTweakNative]::ToggleDesktopIconsRefresh()
        }
    }
    if ($null -ne $p.classicContextMenu) {
        $clsidKey = 'HKCU:\Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32'
        if ($p.classicContextMenu) {
            New-Item -Path $clsidKey -Force | Out-Null
            Set-ItemProperty -Path $clsidKey -Name '(default)' -Value '' -Force | Out-Null
        } else {
            Remove-Item -Path 'HKCU:\Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}' -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    if ($null -ne $p.fileExtensions) {
        Set-RegDword $adv 'HideFileExt' $(if ($p.fileExtensions) { 0 } else { 1 })
        $refreshShell = $true
    }
    if ($null -ne $p.hiddenFiles) {
        Set-RegDword $adv 'Hidden' $(if ($p.hiddenFiles) { 1 } else { 2 })
        $refreshShell = $true
    }

    if ($broadcastTheme) { [WinTweakNative]::BroadcastSettingChange('ImmersiveColorSet') }
    if ($broadcastPolicy) { [WinTweakNative]::BroadcastSettingChange('TraySettings') }
    if ($refreshShell) {
        [WinTweakNative]::BroadcastSettingChange('ShellState')
        [WinTweakNative]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
    }

    Get-CurrentState | ConvertTo-Json -Compress
}
