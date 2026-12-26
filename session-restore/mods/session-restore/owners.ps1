$ErrorActionPreference = 'Stop'
$paths = [Console]::In.ReadToEnd() | ConvertFrom-Json
$processes = @(Get-CimInstance -ClassName Win32_Process -Property ProcessId,ParentProcessId,Name |
    ForEach-Object { @($_.ProcessId, $_.ParentProcessId, $_.Name) -join ':' })
$owners = @{}
if ($paths) {
    Add-Type -Path (Join-Path $PSScriptRoot 'FileOwners.cs')
    foreach ($entry in $paths) {
        $owners[$entry.id] = @([FileOwners]::Get($entry.file))
    }
}
@{ processes = $processes; owners = $owners } | ConvertTo-Json -Depth 4 -Compress
