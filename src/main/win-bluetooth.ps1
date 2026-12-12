param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("list_paired", "connect", "disconnect", "scan_nearby", "pair")]
    [string]$Action,
    [string]$Address = "",
    [string]$DeviceId = ""
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'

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

[Windows.Devices.Enumeration.DeviceInformation, Windows.Devices.Enumeration, ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Bluetooth.BluetoothDevice, Windows.Devices.Bluetooth, ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Bluetooth.BluetoothLEDevice, Windows.Devices.Bluetooth, ContentType=WindowsRuntime] | Out-Null

Add-Type -Language CSharp @"
using System;
using System.Runtime.InteropServices;

public class BtNative {
    [StructLayout(LayoutKind.Sequential)]
    public struct BLUETOOTH_FIND_RADIO_PARAMS {
        public uint dwSize;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct BLUETOOTH_DEVICE_INFO {
        public uint dwSize;
        public ulong Address;
        public uint ulClassofDevice;
        [MarshalAs(UnmanagedType.Bool)] public bool fConnected;
        [MarshalAs(UnmanagedType.Bool)] public bool fRemembered;
        [MarshalAs(UnmanagedType.Bool)] public bool fAuthenticated;
        public SYSTEMTIME stLastSeen;
        public SYSTEMTIME stLastUsed;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 248)] public string szName;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct SYSTEMTIME {
        public ushort wYear, wMonth, wDayOfWeek, wDay, wHour, wMinute, wSecond, wMilliseconds;
    }

    [DllImport("BluetoothAPIs.dll", SetLastError = true)]
    public static extern IntPtr BluetoothFindFirstRadio(ref BLUETOOTH_FIND_RADIO_PARAMS pbtfrp, out IntPtr phRadio);

    [DllImport("BluetoothAPIs.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool BluetoothFindRadioClose(IntPtr hFind);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool CloseHandle(IntPtr hObject);

    [DllImport("BluetoothAPIs.dll", SetLastError = true)]
    public static extern uint BluetoothGetDeviceInfo(IntPtr hRadio, ref BLUETOOTH_DEVICE_INFO pbtdi);

    [DllImport("BluetoothAPIs.dll", SetLastError = true)]
    public static extern uint BluetoothSetServiceState(IntPtr hRadio, ref BLUETOOTH_DEVICE_INFO pbtdi, ref Guid pGuidService, uint dwServiceFlags);

    public static bool SetAudioServicesState(ulong btAddress, bool enable) {
        if (btAddress == 0) return false;
        BLUETOOTH_FIND_RADIO_PARAMS p = new BLUETOOTH_FIND_RADIO_PARAMS();
        p.dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_FIND_RADIO_PARAMS));
        IntPtr hRadio = IntPtr.Zero;
        IntPtr hFind = BluetoothFindFirstRadio(ref p, out hRadio);
        if (hFind == IntPtr.Zero || hRadio == IntPtr.Zero) return false;

        bool anyOk = false;
        try {
            BLUETOOTH_DEVICE_INFO info = new BLUETOOTH_DEVICE_INFO();
            info.dwSize = (uint)Marshal.SizeOf(typeof(BLUETOOTH_DEVICE_INFO));
            info.Address = btAddress;
            BluetoothGetDeviceInfo(hRadio, ref info);

            Guid[] audioGuids = new Guid[] {
                new Guid("0000110B-0000-1000-8000-00805F9B34FB"), // AudioSink (A2DP)
                new Guid("0000111E-0000-1000-8000-00805F9B34FB"), // Handsfree
                new Guid("00001108-0000-1000-8000-00805F9B34FB")  // Headset
            };
            uint flags = enable ? 1u : 0u;
            foreach (var g in audioGuids) {
                Guid svc = g;
                uint res = BluetoothSetServiceState(hRadio, ref info, ref svc, flags);
                if (res == 0) anyOk = true;
            }
        } finally {
            BluetoothFindRadioClose(hFind);
            CloseHandle(hRadio);
        }
        return anyOk;
    }
}
"@

function Get-Kind($majorClassName, $name) {
    $n = ($name + "").ToLower()
    $m = ($majorClassName + "").ToLower()
    if ($m -match 'audio' -or $n -match 'wh-|airpods|buds|head|ear|bose|jbl|sony|speaker|altavoz|cascos|auricular') { return 'audio' }
    if ($m -match 'phone' -or $n -match 'iphone|galaxy|pixel|xiaomi|redmi|poco|phone') { return 'phone' }
    if ($m -match 'peripheral' -or $n -match 'mouse|raton|keyboard|teclado|xbox|dualsense|controller|mando') { return 'peripheral' }
    return 'other'
}

if ($Action -eq "list_paired") {
    $items = New-Object System.Collections.Generic.List[object]
    $seenAddr = @{}

    try {
        $sel = [Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelectorFromPairingState($true)
        $devs = Await-WinRT ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($sel)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
        foreach ($d in $devs) {
            if ([string]::IsNullOrWhiteSpace($d.Name)) { continue }
            $bt = Await-WinRT ([Windows.Devices.Bluetooth.BluetoothDevice]::FromIdAsync($d.Id)) ([Windows.Devices.Bluetooth.BluetoothDevice])
            if (-not $bt) { continue }
            $addr = [uint64]$bt.BluetoothAddress
            if ($seenAddr.ContainsKey($addr)) { continue }
            $seenAddr[$addr] = $true
            $connected = ($bt.ConnectionStatus -eq [Windows.Devices.Bluetooth.BluetoothConnectionStatus]::Connected)
            $major = $bt.ClassOfDevice.MajorClass.ToString()
            $items.Add([PSCustomObject]@{
                id = $d.Id
                name = $d.Name
                address = [string]$addr
                connected = $connected
                kind = (Get-Kind $major $d.Name)
                isBle = $false
            })
        }
    } catch {}

    try {
        $selLe = [Windows.Devices.Bluetooth.BluetoothLEDevice]::GetDeviceSelectorFromPairingState($true)
        $leDevs = Await-WinRT ([Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($selLe)) ([Windows.Devices.Enumeration.DeviceInformationCollection])
        foreach ($d in $leDevs) {
            if ([string]::IsNullOrWhiteSpace($d.Name)) { continue }
            $ble = Await-WinRT ([Windows.Devices.Bluetooth.BluetoothLEDevice]::FromIdAsync($d.Id)) ([Windows.Devices.Bluetooth.BluetoothLEDevice])
            if (-not $ble) { continue }
            $addr = [uint64]$ble.BluetoothAddress
            if ($seenAddr.ContainsKey($addr)) { continue }
            $seenAddr[$addr] = $true
            $connected = ($ble.ConnectionStatus -eq [Windows.Devices.Bluetooth.BluetoothConnectionStatus]::Connected)
            $items.Add([PSCustomObject]@{
                id = $d.Id
                name = $d.Name
                address = [string]$addr
                connected = $connected
                kind = (Get-Kind 'ble' $d.Name)
                isBle = $true
            })
        }
    } catch {}

    @($items | Sort-Object -Property @{Expression={$_.connected}; Descending=$true}, Name) | ConvertTo-Json -Compress
    exit 0
}

if ($Action -eq "connect" -or $Action -eq "disconnect") {
    $enable = ($Action -eq "connect")
    $addrNum = [uint64]0
    [void][uint64]::TryParse($Address, [ref]$addrNum)
    $ok = [BtNative]::SetAudioServicesState($addrNum, $enable)
    [PSCustomObject]@{ ok = $ok } | ConvertTo-Json -Compress
    exit 0
}

if ($Action -eq "scan_nearby") {
    $results = New-Object System.Collections.Generic.List[object]
    $seen = @{}
    try {
        $sel = [Windows.Devices.Bluetooth.BluetoothDevice]::GetDeviceSelectorFromPairingState($false)
        $op = [Windows.Devices.Enumeration.DeviceInformation]::FindAllAsync($sel)
        $task = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
            $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
        } | Select-Object -First 1
        $netTask = $task.MakeGenericMethod([Windows.Devices.Enumeration.DeviceInformationCollection]).Invoke($null, @($op))
        [void]$netTask.Wait(9000)
        if ($netTask.IsCompleted) {
            foreach ($d in $netTask.Result) {
                if ([string]::IsNullOrWhiteSpace($d.Name) -or $seen.ContainsKey($d.Id)) { continue }
                $seen[$d.Id] = $true
                $results.Add([PSCustomObject]@{
                    id = $d.Id
                    name = $d.Name
                    canPair = [bool]$d.Pairing.CanPair
                })
            }
        }
    } catch {}
    @($results) | ConvertTo-Json -Compress
    exit 0
}

if ($Action -eq "pair" -and $DeviceId) {
    $ok = $false
    try {
        $di = Await-WinRT ([Windows.Devices.Enumeration.DeviceInformation]::CreateFromIdAsync($DeviceId)) ([Windows.Devices.Enumeration.DeviceInformation])
        if ($di -and $di.Pairing.CanPair) {
            $res = Await-WinRT ($di.Pairing.PairAsync()) ([Windows.Devices.Enumeration.DevicePairingResult])
            $ok = ($res.Status -eq [Windows.Devices.Enumeration.DevicePairingResultStatus]::Paired -or $res.Status -eq [Windows.Devices.Enumeration.DevicePairingResultStatus]::AlreadyPaired)
        }
    } catch {}
    [PSCustomObject]@{ ok = $ok } | ConvertTo-Json -Compress
    exit 0
}
