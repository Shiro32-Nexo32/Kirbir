[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'

# CPU %
$cpu = 0
try {
    $cpu = [math]::Round((Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average)
} catch {}

# RAM
$ramPct = 0
$ramUsedGb = 0
$ramTotalGb = 0
try {
    $os = Get-CimInstance Win32_OperatingSystem
    $totalKb = $os.TotalVisibleMemorySize
    $freeKb = $os.FreePhysicalMemory
    $usedKb = $totalKb - $freeKb
    $ramPct = [math]::Round(($usedKb / $totalKb) * 100)
    $ramUsedGb = [math]::Round($usedKb / 1048576, 1)
    $ramTotalGb = [math]::Round($totalKb / 1048576, 1)
} catch {}

# GPU & Temp via nvidia-smi if available
$gpuPct = 0
$gpuTemp = -1
$gpuName = ""
try {
    $nv = & nvidia-smi --query-gpu=utilization.gpu,temperature.gpu,name --format=csv,noheader,nounits 2>$null
    if ($nv) {
        $parts = ($nv -split ',') | ForEach-Object { $_.Trim() }
        if ($parts.Count -ge 2) {
            $gpuPct = [int]$parts[0]
            $gpuTemp = [int]$parts[1]
            $gpuName = $parts[2]
        }
    }
} catch {}

# Network bytes/sec snapshot
$netDownKb = 0
$netUpKb = 0
try {
    $nic = Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface | Sort-Object BytesTotalPersec -Descending | Select-Object -First 1
    if ($nic) {
        $netDownKb = [math]::Round($nic.BytesReceivedPersec / 1024, 1)
        $netUpKb = [math]::Round($nic.BytesSentPersec / 1024, 1)
    }
} catch {}

[PSCustomObject]@{
    cpu = $cpu
    ramPct = $ramPct
    ramUsedGb = $ramUsedGb
    ramTotalGb = $ramTotalGb
    gpuPct = $gpuPct
    gpuTemp = $gpuTemp
    gpuName = $gpuName
    netDownKb = $netDownKb
    netUpKb = $netUpKb
} | ConvertTo-Json -Compress
