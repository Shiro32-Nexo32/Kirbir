$ErrorActionPreference = 'SilentlyContinue'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Windows.Forms
Add-Type -Language CSharp @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public class KirbyDaemonNative {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
        public int X;
        public int Y;
    }

    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT {
        public uint type;
        public InputUnion u;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo;
    }

    public static void SendUnicodeText(string text) {
        if (string.IsNullOrEmpty(text)) return;
        foreach (char ch in text) {
            if (ch == '\r') continue;
            if (ch == '\n') {
                keybd_event(0x0D, 0, 0, UIntPtr.Zero);
                keybd_event(0x0D, 0, 2, UIntPtr.Zero);
                continue;
            }
            var inputs = new INPUT[2];
            inputs[0].type = 1;
            inputs[0].u.ki.wVk = 0;
            inputs[0].u.ki.wScan = (ushort)ch;
            inputs[0].u.ki.dwFlags = 0x0004; // KEYEVENTF_UNICODE
            inputs[1].type = 1;
            inputs[1].u.ki.wVk = 0;
            inputs[1].u.ki.wScan = (ushort)ch;
            inputs[1].u.ki.dwFlags = 0x0004 | 0x0002; // KEYEVENTF_UNICODE | KEYEVENTF_KEYUP
            SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
        }
    }

    public static void KeyDown(byte vk) {
        if (vk != 0) keybd_event(vk, 0, 0, UIntPtr.Zero);
    }

    public static void KeyUp(byte vk) {
        if (vk != 0) keybd_event(vk, 0, 2, UIntPtr.Zero);
    }

    public static void TapKey(byte vk) {
        if (vk != 0) {
            keybd_event(vk, 0, 0, UIntPtr.Zero);
            keybd_event(vk, 0, 2, UIntPtr.Zero);
        }
    }

    public static void ReleaseAllModifiers() {
        byte[] mods = new byte[] { 0x12, 0x11, 0x10, 0x5B };
        foreach (byte m in mods) keybd_event(m, 0, 2, UIntPtr.Zero);
    }
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("powrprof.dll", EntryPoint="PowerSetActiveOverlayScheme")] public static extern uint PowerSetActiveOverlayScheme(Guid OverlaySchemeGuid);

    public static void SendMediaKey(string key) {
        byte vk = 0;
        if (key == "playpause") vk = 0xB3;
        else if (key == "next") vk = 0xB0;
        else if (key == "prev") vk = 0xB1;
        if (vk != 0) {
            keybd_event(vk, 0, 0, UIntPtr.Zero);
            keybd_event(vk, 0, 2, UIntPtr.Zero);
        }
    }

    public enum EDataFlow { eRender = 0, eCapture = 1, eAll = 2 }
    public enum ERole { eConsole = 0, eMultimedia = 1, eCommunications = 2 }

    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), ComImport]
    private class MMDeviceEnumeratorComObject {}

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceEnumerator {
        int EnumAudioEndpoints(EDataFlow dataFlow, uint dwStateMask, out IMMDeviceCollection ppDevices);
        int GetDefaultAudioEndpoint(EDataFlow dataFlow, ERole role, out IMMDevice ppEndpoint);
        int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);
        int RegisterEndpointNotificationCallback(IntPtr pClient);
        int UnregisterEndpointNotificationCallback(IntPtr pClient);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDeviceCollection {
        int GetCount(out uint pcDevices);
        int Item(uint nDevice, out IMMDevice ppDevice);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevice {
        int Activate(ref Guid iid, uint dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        int OpenPropertyStore(uint stgmAccess, out IPropertyStore ppProperties);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
        int GetState(out uint pdwState);
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPERTYKEY {
        public Guid fmtid;
        public uint pid;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROPVARIANT {
        public ushort vt;
        public ushort wReserved1;
        public ushort wReserved2;
        public ushort wReserved3;
        public IntPtr p;
        public IntPtr p2;
    }

    [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore {
        int GetCount(out uint cProps);
        int GetAt(uint iProp, out PROPERTYKEY pkey);
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
        int SetValue(ref PROPERTYKEY key, ref PROPVARIANT propvar);
        int Commit();
    }

    [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioEndpointVolume {
        int RegisterControlChangeNotify(IntPtr pNotify);
        int UnregisterControlChangeNotify(IntPtr pNotify);
        int GetChannelCount(out uint pnChannelCount);
        int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
        int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
        int GetMasterVolumeLevel(out float pfLevelDB);
        int GetMasterVolumeLevelScalar(out float pfLevel);
        int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);
        int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);
        int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);
        int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }

    [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionManager2 {
        int GetAudioSessionControl(IntPtr AudioSessionGuid, uint StreamFlags, out IntPtr SessionControl);
        int GetSimpleAudioVolume(IntPtr AudioSessionGuid, uint StreamFlags, out ISimpleAudioVolume AudioVolume);
        int GetSessionEnumerator(out IAudioSessionEnumerator SessionEnum);
    }

    [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionEnumerator {
        int GetCount(out int SessionCount);
        int GetSession(int SessionIndex, out IAudioSessionControl Session);
    }

    [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionControl {
        int GetState(out int pRetVal);
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);
        int GetGroupingParam(out Guid pRetVal);
        int SetGroupingParam(ref Guid Override, ref Guid EventContext);
        int RegisterAudioSessionNotification(IntPtr NewNotifications);
        int UnregisterAudioSessionNotification(IntPtr NewNotifications);
    }

    [Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IAudioSessionControl2 : IAudioSessionControl {
        new int GetState(out int pRetVal);
        new int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        new int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);
        new int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        new int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string Value, ref Guid EventContext);
        new int GetGroupingParam(out Guid pRetVal);
        new int SetGroupingParam(ref Guid Override, ref Guid EventContext);
        new int RegisterAudioSessionNotification(IntPtr NewNotifications);
        new int UnregisterAudioSessionNotification(IntPtr NewNotifications);
        int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string pRetVal);
        int GetProcessId(out uint pRetVal);
        int IsSystemSoundsSession();
        int SetDuckingPreference(bool optOut);
    }

    [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISimpleAudioVolume {
        int SetMasterVolume(float fLevel, ref Guid EventContext);
        int GetMasterVolume(out float pfLevel);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid EventContext);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);
    }

    [Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9"), ComImport]
    private class PolicyConfigClient {}

    [Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPolicyConfig {
        int GetMixFormat(string pszDeviceName, IntPtr ppFormat);
        int GetDeviceFormat(string pszDeviceName, int bDefault, IntPtr ppFormat);
        int ResetDeviceFormat(string pszDeviceName);
        int SetDeviceFormat(string pszDeviceName, IntPtr pEndpointFormat, IntPtr MixFormat);
        int GetProcessingPeriod(string pszDeviceName, int bDefault, IntPtr pmftDefaultPeriod, IntPtr pmftMinimumPeriod);
        int SetProcessingPeriod(string pszDeviceName, IntPtr pmftPeriod);
        int GetShareMode(string pszDeviceName, IntPtr pMode);
        int SetShareMode(string pszDeviceName, IntPtr mode);
        int GetPropertyValue(string pszDeviceName, int bFxStore, IntPtr key, IntPtr pv);
        int SetPropertyValue(string pszDeviceName, int bFxStore, IntPtr key, IntPtr pv);
        int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string pszDeviceName, ERole role);
        int SetEndpointVisibility(string pszDeviceName, int bVisible);
    }

    private static string GetFriendlyName(IMMDevice device) {
        try {
            IPropertyStore props;
            device.OpenPropertyStore(0, out props);
            PROPERTYKEY key = new PROPERTYKEY {
                fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"),
                pid = 14
            };
            PROPVARIANT pv;
            props.GetValue(ref key, out pv);
            if (pv.vt == 31 && pv.p != IntPtr.Zero) return Marshal.PtrToStringUni(pv.p);
        } catch {}
        return "Audio Device";
    }

    public static int GetMasterVolume() {
        try {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDevice dev;
            en.GetDefaultAudioEndpoint(EDataFlow.eRender, ERole.eMultimedia, out dev);
            Guid iid = typeof(IAudioEndpointVolume).GUID;
            object o;
            dev.Activate(ref iid, 23, IntPtr.Zero, out o);
            var vol = (IAudioEndpointVolume)o;
            float level = 0;
            vol.GetMasterVolumeLevelScalar(out level);
            return (int)Math.Round(level * 100);
        } catch { return 50; }
    }

    public static void SetMasterVolume(int percent) {
        try {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDevice dev;
            en.GetDefaultAudioEndpoint(EDataFlow.eRender, ERole.eMultimedia, out dev);
            Guid iid = typeof(IAudioEndpointVolume).GUID;
            object o;
            dev.Activate(ref iid, 23, IntPtr.Zero, out o);
            var vol = (IAudioEndpointVolume)o;
            Guid g = Guid.Empty;
            vol.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, percent)) / 100.0f, ref g);
        } catch {}
    }

    public static bool GetMicMuted() {
        try {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDevice dev;
            en.GetDefaultAudioEndpoint(EDataFlow.eCapture, ERole.eCommunications, out dev);
            Guid iid = typeof(IAudioEndpointVolume).GUID;
            object o;
            dev.Activate(ref iid, 23, IntPtr.Zero, out o);
            var vol = (IAudioEndpointVolume)o;
            bool muted = false;
            vol.GetMute(out muted);
            return muted;
        } catch { return false; }
    }

    public static bool ToggleMicMute() {
        try {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDevice dev;
            en.GetDefaultAudioEndpoint(EDataFlow.eCapture, ERole.eCommunications, out dev);
            Guid iid = typeof(IAudioEndpointVolume).GUID;
            object o;
            dev.Activate(ref iid, 23, IntPtr.Zero, out o);
            var vol = (IAudioEndpointVolume)o;
            bool muted = false;
            vol.GetMute(out muted);
            Guid g = Guid.Empty;
            vol.SetMute(!muted, ref g);
            return !muted;
        } catch { return false; }
    }

    public static List<Dictionary<string, object>> GetDevices() {
        var list = new List<Dictionary<string, object>>();
        try {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            string defaultId = "";
            try {
                IMMDevice defDev;
                en.GetDefaultAudioEndpoint(EDataFlow.eRender, ERole.eMultimedia, out defDev);
                defDev.GetId(out defaultId);
            } catch {}
            IMMDeviceCollection col;
            en.EnumAudioEndpoints(EDataFlow.eRender, 1, out col);
            uint count = 0;
            col.GetCount(out count);
            for (uint i = 0; i < count; i++) {
                IMMDevice dev;
                col.Item(i, out dev);
                string id;
                dev.GetId(out id);
                list.Add(new Dictionary<string, object> {
                    { "id", id },
                    { "name", GetFriendlyName(dev) },
                    { "isDefault", id == defaultId }
                });
            }
        } catch {}
        return list;
    }

    public static void SwitchDevice(string deviceId) {
        try {
            var pc = (IPolicyConfig)new PolicyConfigClient();
            pc.SetDefaultEndpoint(deviceId, ERole.eConsole);
            pc.SetDefaultEndpoint(deviceId, ERole.eMultimedia);
            pc.SetDefaultEndpoint(deviceId, ERole.eCommunications);
        } catch {}
    }

    public static List<Dictionary<string, object>> GetAppSessions() {
        var list = new List<Dictionary<string, object>>();
        var seen = new HashSet<int>();
        try {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDevice dev;
            en.GetDefaultAudioEndpoint(EDataFlow.eRender, ERole.eMultimedia, out dev);
            Guid iid = typeof(IAudioSessionManager2).GUID;
            object o;
            dev.Activate(ref iid, 23, IntPtr.Zero, out o);
            var mgr = (IAudioSessionManager2)o;
            IAudioSessionEnumerator sessEnum;
            mgr.GetSessionEnumerator(out sessEnum);
            int count = 0;
            sessEnum.GetCount(out count);
            for (int i = 0; i < count; i++) {
                IAudioSessionControl ctrl;
                sessEnum.GetSession(i, out ctrl);
                var ctrl2 = ctrl as IAudioSessionControl2;
                if (ctrl2 == null) continue;
                uint pid = 0;
                ctrl2.GetProcessId(out pid);
                if (pid == 0 || seen.Contains((int)pid)) continue;
                seen.Add((int)pid);
                var sav = ctrl as ISimpleAudioVolume;
                float vol = 1.0f;
                bool muted = false;
                if (sav != null) {
                    sav.GetMasterVolume(out vol);
                    sav.GetMute(out muted);
                }
                string pname = "App";
                try {
                    var p = System.Diagnostics.Process.GetProcessById((int)pid);
                    pname = p.ProcessName;
                } catch {}
                if (pname == "electron" || pname == "kirby-island") continue;
                list.Add(new Dictionary<string, object> {
                    { "pid", (int)pid },
                    { "name", pname },
                    { "volume", (int)Math.Round(vol * 100) },
                    { "muted", muted }
                });
            }
        } catch {}
        return list;
    }

    public static void SetAppVolume(int targetPid, int percent) {
        try {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDevice dev;
            en.GetDefaultAudioEndpoint(EDataFlow.eRender, ERole.eMultimedia, out dev);
            Guid iid = typeof(IAudioSessionManager2).GUID;
            object o;
            dev.Activate(ref iid, 23, IntPtr.Zero, out o);
            var mgr = (IAudioSessionManager2)o;
            IAudioSessionEnumerator sessEnum;
            mgr.GetSessionEnumerator(out sessEnum);
            int count = 0;
            sessEnum.GetCount(out count);
            for (int i = 0; i < count; i++) {
                IAudioSessionControl ctrl;
                sessEnum.GetSession(i, out ctrl);
                var ctrl2 = ctrl as IAudioSessionControl2;
                if (ctrl2 == null) continue;
                uint pid = 0;
                ctrl2.GetProcessId(out pid);
                if ((int)pid == targetPid) {
                    var sav = ctrl as ISimpleAudioVolume;
                    if (sav != null) {
                        Guid g = Guid.Empty;
                        sav.SetMasterVolume(Math.Max(0, Math.Min(100, percent)) / 100.0f, ref g);
                    }
                }
            }
        } catch {}
    }

    public static List<Dictionary<string, object>> GetOpenWindows() {
        var list = new List<Dictionary<string, object>>();
        var skip = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "TextInputHost", "ApplicationFrameHost", "ShellExperienceHost", "SystemSettings",
            "SearchHost", "StartMenuExperienceHost", "electron", "kirby-island"
        };
        long fg = GetForegroundWindow().ToInt64();
        EnumWindows((hWnd, lParam) => {
            if (!IsWindowVisible(hWnd)) return true;
            var sb = new StringBuilder(256);
            GetWindowText(hWnd, sb, 256);
            string title = sb.ToString().Trim();
            if (string.IsNullOrWhiteSpace(title) || title == "Program Manager") return true;
            uint wpid = 0;
            GetWindowThreadProcessId(hWnd, out wpid);
            if (wpid == 0) return true;
            try {
                var p = System.Diagnostics.Process.GetProcessById((int)wpid);
                if (!skip.Contains(p.ProcessName)) {
                    long h = hWnd.ToInt64();
                    list.Add(new Dictionary<string, object> {
                        { "hwnd", h },
                        { "pid", (int)wpid },
                        { "name", p.ProcessName },
                        { "title", title },
                        { "isForeground", h == fg }
                    });
                }
            } catch {}
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
"@

[void][KirbyDaemonNative]::SetProcessDPIAware()
$wsShell = New-Object -ComObject WScript.Shell
$shellApp = New-Object -ComObject Shell.Application

$vkMap = @{
    "alt" = 0x12; "ctrl" = 0x11; "control" = 0x11; "shift" = 0x10; "win" = 0x5B; "meta" = 0x5B
    "tab" = 0x09; "enter" = 0x0D; "escape" = 0x1B; "esc" = 0x1B; "space" = 0x20
    "backspace" = 0x08; "delete" = 0x2E; "del" = 0x2E; "insert" = 0x2D
    "home" = 0x24; "end" = 0x23; "pgup" = 0x21; "pageup" = 0x21; "pgdn" = 0x22; "pagedown" = 0x22
    "left" = 0x25; "arrowleft" = 0x25; "up" = 0x26; "arrowup" = 0x26
    "right" = 0x27; "arrowright" = 0x27; "down" = 0x28; "arrowdown" = 0x28
    "f1" = 0x70; "f2" = 0x71; "f3" = 0x72; "f4" = 0x73; "f5" = 0x74; "f6" = 0x75
    "f7" = 0x76; "f8" = 0x77; "f9" = 0x78; "f10" = 0x79; "f11" = 0x7A; "f12" = 0x7B
    "printscreen" = 0x2C
}

function Resolve-Vk([string]$name) {
    if ([string]::IsNullOrWhiteSpace($name)) { return [byte]0 }
    $k = $name.Trim().ToLowerInvariant()
    if ($vkMap.ContainsKey($k)) { return [byte]$vkMap[$k] }
    if ($k.Length -eq 1) {
        $ch = $k[0]
        if ($ch -ge 'a' -and $ch -le 'z') { return [byte]([int][char]::ToUpperInvariant($ch)) }
        if ($ch -ge '0' -and $ch -le '9') { return [byte]([int]$ch) }
    }
    return [byte]0
}

$keyMap = @{
    "f" = "f"; "k" = "k"; "j" = "j"; "l" = "l"; "m" = "m"; "c" = "c"; "b" = "b"; "w" = "w"
    "f5" = "{F5}"; "shift_f5" = "+{F5}"; "space" = " "; "enter" = "{ENTER}"; "escape" = "{ESC}"
    "tab" = "{TAB}"; "up" = "{UP}"; "down" = "{DOWN}"; "left" = "{LEFT}"; "right" = "{RIGHT}"
    "pgup" = "{PGUP}"; "pgdn" = "{PGDN}"; "alt_left" = "%{LEFT}"; "alt_right" = "%{RIGHT}"
    "ctrl_w" = "^w"; "ctrl_t" = "^t"; "ctrl_r" = "^r"; "ctrl_tab" = "^{TAB}"
}

$skipMonitorProcs = @(
    "explorer", "TextInputHost", "ApplicationFrameHost", "ShellExperienceHost",
    "SystemSettings", "SearchHost", "StartMenuExperienceHost", "electron",
    "kirby-island", "pwsh", "powershell", "conhost", "cmd", "WindowsTerminal"
)
$skipWindowProcs = @(
    "TextInputHost", "ApplicationFrameHost", "ShellExperienceHost", "SystemSettings",
    "SearchHost", "StartMenuExperienceHost", "electron", "kirby-island"
)
$ignoreFsShell = @("explorer", "ShellExperienceHost", "SearchHost", "StartMenuExperienceHost", "TextInputHost", "electron")

function Handle-MonitorSnapshot {
    $fgHwnd = [KirbyDaemonNative]::GetForegroundWindow()
    $fgPid = [uint32]0
    $fgName = ""
    $fgTitle = ""
    $isFullscreen = $false

    if ($fgHwnd -ne [IntPtr]::Zero) {
        [void][KirbyDaemonNative]::GetWindowThreadProcessId($fgHwnd, [ref]$fgPid)
        $fgSb = New-Object System.Text.StringBuilder 512
        [void][KirbyDaemonNative]::GetWindowText($fgHwnd, $fgSb, 512)
        $fgTitle = $fgSb.ToString()
        if ($fgPid -gt 0) {
            try { $fgName = (Get-Process -Id $fgPid -ErrorAction Stop).ProcessName } catch {}
        }
        $rect = New-Object KirbyDaemonNative+RECT
        if ([KirbyDaemonNative]::GetWindowRect($fgHwnd, [ref]$rect) -and -not [KirbyDaemonNative]::IsIconic($fgHwnd)) {
            $bounds = ([System.Windows.Forms.Screen]::FromHandle($fgHwnd)).Bounds
            if ($ignoreFsShell -notcontains $fgName -and $fgTitle -ne "Program Manager") {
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

    $procs = Get-Process | Where-Object {
        $_.MainWindowHandle -ne [IntPtr]::Zero -and
        -not [string]::IsNullOrWhiteSpace($_.MainWindowTitle) -and
        ($skipMonitorProcs -notcontains $_.ProcessName)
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

    return [PSCustomObject]@{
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
}

function Handle-WindowsList {
    return @([KirbyDaemonNative]::GetOpenWindows())
}

function Handle-LaunchBatch($items) {
    if (-not $items) { return $true }
    $allProcs = Get-Process | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }
    foreach ($item in $items) {
        $name = [string]$item.name
        $procKey = ([string]$item.process -replace '\.exe$','')
        $target = [string]$item.target
        if (-not $procKey) { $procKey = ($name -replace '\.exe$','') }
        $running = $allProcs | Where-Object {
            $_.ProcessName -ieq $procKey -or
            $_.ProcessName -ieq ($name -replace '\.exe$','') -or
            $_.MainWindowTitle -ilike "*$name*"
        } | Select-Object -First 1
        if ($running) {
            [void]$wsShell.AppActivate($running.Id)
            continue
        }
        if ($target -and $target.StartsWith('shell:AppsFolder\')) {
            Start-Process -FilePath "explorer.exe" -ArgumentList $target | Out-Null
        } elseif ($target -and (Test-Path $target)) {
            Start-Process -FilePath $target | Out-Null
        } elseif ($name) {
            Start-Process -FilePath $name | Out-Null
        }
    }
    return $true
}

function Handle-KillBatch($targets) {
    if (-not $targets) { return $true }
    foreach ($t in $targets) {
        if ($t.pid) {
            Stop-Process -Id ([int]$t.pid) -Force -ErrorAction SilentlyContinue | Out-Null
        } elseif ($t.name) {
            $safe = ([string]$t.name) -replace '[^a-zA-Z0-9._-]', ''
            if ($safe) {
                Get-Process -Name $safe -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue | Out-Null
            }
        }
    }
    return $true
}

function Handle-QuickStatus {
    $dndPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings'
    $toast = 1
    try { $toast = (Get-ItemProperty -Path $dndPath -Name 'NOC_GLOBAL_SETTING_TOASTS_ENABLED' -ErrorAction Stop).NOC_GLOBAL_SETTING_TOASTS_ENABLED } catch {}
    $wifi = 'Unknown'
    try {
        $adapter = Get-NetAdapter | Where-Object { $_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11' -or $_.Name -match 'Wi-Fi' } | Select-Object -First 1
        if ($adapter) { $wifi = if ($adapter.Status -eq 'Up') { 'On' } else { 'Off' } }
    } catch {}
    $bt = 'Off'
    try {
        $btDev = Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'OK' } | Select-Object -First 1
        if ($btDev) { $bt = 'On' }
    } catch {}
    $brightness = -1
    try {
        $b = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1
        if ($b) { $brightness = [int]$b.CurrentBrightness }
    } catch {}
    return [PSCustomObject]@{ dnd = ($toast -eq 0); wifi = $wifi; bluetooth = $bt; brightness = $brightness }
}

# Signal ready to Node
[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    $reqId = 0
    try {
        $req = $line | ConvertFrom-Json
        $reqId = [int]$req.id
        $op = [string]$req.op
        $p = $req.params
        $data = $null

        switch ($op) {
            "ping" { $data = "pong" }
            "monitor_snapshot" { $data = Handle-MonitorSnapshot }
            "audio_status" {
                $data = [PSCustomObject]@{
                    masterVolume = [KirbyDaemonNative]::GetMasterVolume()
                    micMuted = [KirbyDaemonNative]::GetMicMuted()
                    devices = [KirbyDaemonNative]::GetDevices()
                    appSessions = [KirbyDaemonNative]::GetAppSessions()
                }
            }
            "audio_set_master" {
                [KirbyDaemonNative]::SetMasterVolume([int]$p.value)
                $data = $true
            }
            "audio_toggle_mic" {
                $data = [PSCustomObject]@{ micMuted = [KirbyDaemonNative]::ToggleMicMute() }
            }
            "audio_set_app" {
                [KirbyDaemonNative]::SetAppVolume([int]$p.pid, [int]$p.value)
                $data = $true
            }
            "audio_switch_device" {
                if ($p.deviceId) { [KirbyDaemonNative]::SwitchDevice([string]$p.deviceId) }
                $data = $true
            }
            "audio_media_key" {
                [KirbyDaemonNative]::SendMediaKey([string]$p.key)
                $data = $true
            }
            "windows_list" { $data = Handle-WindowsList }
            "window_focus" {
                $h = [int64]$p.hwnd
                if ($h -ne 0) {
                    $ptr = [IntPtr]::new($h)
                    [void][KirbyDaemonNative]::ShowWindow($ptr, 9)
                    [void][KirbyDaemonNative]::SetForegroundWindow($ptr)
                }
                $data = $true
            }
            "window_back" {
                $h = [int64]$p.hwnd
                if ($h -ne 0) {
                    $ptr = [IntPtr]::new($h)
                    [void][KirbyDaemonNative]::SetWindowPos($ptr, [IntPtr]::new(1), 0, 0, 0, 0, 0x0013)
                }
                $data = $true
            }
            "window_move" {
                $h = [int64]$p.hwnd
                $idx = [int]$p.monitorIndex
                $screens = [System.Windows.Forms.Screen]::AllScreens
                if ($h -ne 0 -and $idx -ge 0 -and $idx -lt $screens.Length) {
                    $area = $screens[$idx].WorkingArea
                    $ptr = [IntPtr]::new($h)
                    [void][KirbyDaemonNative]::ShowWindow($ptr, 9)
                    [void][KirbyDaemonNative]::MoveWindow($ptr, $area.X + 40, $area.Y + 40, [math]::Min(1280, $area.Width - 80), [math]::Min(820, $area.Height - 80), $true)
                    [void][KirbyDaemonNative]::ShowWindow($ptr, 3)
                    [void][KirbyDaemonNative]::SetForegroundWindow($ptr)
                }
                $data = $true
            }
            "input_sendkey" {
                $k = [string]$p.key
                if ($keyMap.ContainsKey($k)) {
                    [System.Windows.Forms.SendKeys]::SendWait($keyMap[$k])
                }
                $data = $true
            }
            "input_type" {
                $txt = [string]$p.text
                if (-not [string]::IsNullOrEmpty($txt)) {
                    [KirbyDaemonNative]::SendUnicodeText($txt)
                }
                if ($p.pressEnter) {
                    Start-Sleep -Milliseconds 35
                    [KirbyDaemonNative]::TapKey(0x0D)
                }
                $data = $true
            }
            "input_char" {
                $txt = [string]$p.text
                if (-not [string]::IsNullOrEmpty($txt)) {
                    [KirbyDaemonNative]::SendUnicodeText($txt)
                }
                $data = $true
            }
            "input_combo" {
                $mods = @()
                if ($p.modifiers) {
                    foreach ($m in $p.modifiers) {
                        $vkM = Resolve-Vk ([string]$m)
                        if ($vkM -ne 0) { $mods += $vkM }
                    }
                }
                $vkKey = Resolve-Vk ([string]$p.key)
                $rep = [math]::Max(1, [math]::Min(12, [int]($p.repeat)))
                if ($rep -lt 1) { $rep = 1 }
                try {
                    foreach ($m in $mods) { [KirbyDaemonNative]::KeyDown($m) }
                    if ($mods.Count -gt 0) { Start-Sleep -Milliseconds 25 }
                    for ($i = 0; $i -lt $rep; $i++) {
                        if ($vkKey -ne 0) { [KirbyDaemonNative]::TapKey($vkKey) }
                        if ($rep -gt 1 -and $i -lt ($rep - 1)) { Start-Sleep -Milliseconds 65 }
                    }
                    if ($mods.Count -gt 0) { Start-Sleep -Milliseconds 25 }
                } finally {
                    for ($i = $mods.Count - 1; $i -ge 0; $i--) {
                        [KirbyDaemonNative]::KeyUp($mods[$i])
                    }
                }
                $data = $true
            }
            "input_hold" {
                $k = [string]$p.key
                if ($k -eq "release_all") {
                    [KirbyDaemonNative]::ReleaseAllModifiers()
                } else {
                    $vkH = Resolve-Vk $k
                    if ($vkH -ne 0) {
                        if ($p.down) { [KirbyDaemonNative]::KeyDown($vkH) }
                        else { [KirbyDaemonNative]::KeyUp($vkH) }
                    }
                }
                $data = $true
            }
            "launch_batch" { $data = Handle-LaunchBatch $p.items }
            "kill_batch" { $data = Handle-KillBatch $p.targets }
            "minimize_all" {
                $shellApp.MinimizeAll()
                $data = $true
            }
            "set_dnd" {
                $val = if ($p.enabled) { 0 } else { 1 }
                $dndPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings'
                if (-not (Test-Path $dndPath)) { New-Item -Path $dndPath -Force | Out-Null }
                Set-ItemProperty -Path $dndPath -Name 'NOC_GLOBAL_SETTING_TOASTS_ENABLED' -Value $val -Type DWord -Force | Out-Null
                $data = $true
            }
            "quick_status" { $data = Handle-QuickStatus }
            "toggle_wifi" {
                $adapter = Get-NetAdapter | Where-Object { $_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11' -or $_.Name -match 'Wi-Fi' } | Select-Object -First 1
                if ($adapter) {
                    if ($adapter.Status -eq 'Up') { Disable-NetAdapter -Name $adapter.Name -Confirm:$false -ErrorAction SilentlyContinue | Out-Null }
                    else { Enable-NetAdapter -Name $adapter.Name -Confirm:$false -ErrorAction SilentlyContinue | Out-Null }
                }
                $data = $true
            }
            "set_brightness" {
                $val = [math]::Max(5, [math]::Min(100, [int]$p.value))
                try {
                    $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
                    if ($m) { Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = $val } | Out-Null }
                } catch {}
                $data = $true
            }
            "set_power_plan" {
                $plan = [string]$p.plan
                $guid = [string]$p.guid
                $existing = (& powercfg /list 2>$null) -join "`n"
                if ($guid -match '^[0-9a-fA-F-]+$' -and $existing -match [regex]::Escape($guid)) {
                    & powercfg /setactive $guid | Out-Null
                }
                # Windows 11 Modern Standby: apply Overlay Power Mode + Energy Saver threshold
                $overlay = [Guid]::Empty
                $esThresh = 20
                if ($plan -eq "saver") {
                    $overlay = [Guid]"961cc777-2547-4f9d-8174-7d86181b8a7a"
                    $esThresh = 100
                } elseif ($plan -eq "high") {
                    $overlay = [Guid]"ded574b5-45a0-4f42-8737-46345c09c238"
                    $esThresh = 20
                } else {
                    $overlay = [Guid]::Empty
                    $esThresh = 20
                }
                try { [void][KirbyDaemonNative]::PowerSetActiveOverlayScheme($overlay) } catch {}
                & powercfg /setdcvalueindex SCHEME_CURRENT SUB_ENERGYSAVER ESBATTTHRESHOLD $esThresh | Out-Null
                & powercfg /setactive SCHEME_CURRENT | Out-Null
                $data = $true
            }
            default {
                throw "Unknown op: $op"
            }
        }

        $resp = [PSCustomObject]@{ id = $reqId; ok = $true; data = $data } | ConvertTo-Json -Depth 6 -Compress
        [Console]::Out.WriteLine($resp)
        [Console]::Out.Flush()
    } catch {
        $errMsg = $_.Exception.Message
        $resp = [PSCustomObject]@{ id = $reqId; ok = $false; error = $errMsg } | ConvertTo-Json -Depth 3 -Compress
        [Console]::Out.WriteLine($resp)
        [Console]::Out.Flush()
    }
}
