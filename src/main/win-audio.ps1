param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("status", "set_master", "toggle_mic_mute", "set_app_volume", "switch_device", "media_key")]
    [string]$Action,
    [int]$Value = 50,
    [int]$TargetPid = 0,
    [string]$DeviceId = "",
    [string]$Key = ""
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -Language CSharp @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class WinAudioNative {
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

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
            if (pv.vt == 31 && pv.p != IntPtr.Zero) {
                return Marshal.PtrToStringUni(pv.p);
            }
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
}
"@

switch ($Action) {
    "status" {
        $res = [PSCustomObject]@{
            masterVolume = [WinAudioNative]::GetMasterVolume()
            micMuted = [WinAudioNative]::GetMicMuted()
            devices = [WinAudioNative]::GetDevices()
            appSessions = [WinAudioNative]::GetAppSessions()
        }
        $res | ConvertTo-Json -Depth 4 -Compress
    }
    "set_master" {
        [WinAudioNative]::SetMasterVolume($Value)
    }
    "toggle_mic_mute" {
        $muted = [WinAudioNative]::ToggleMicMute()
        [PSCustomObject]@{ micMuted = $muted } | ConvertTo-Json -Compress
    }
    "set_app_volume" {
        [WinAudioNative]::SetAppVolume($TargetPid, $Value)
    }
    "switch_device" {
        if ($DeviceId) { [WinAudioNative]::SwitchDevice($DeviceId) }
    }
    "media_key" {
        [WinAudioNative]::SendMediaKey($Key)
    }
}
