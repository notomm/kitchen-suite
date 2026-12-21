# Colander's Windows input agent: compiles win-agent.cs, then answers one JSON command per line on stdin.
# Started by Colander for a run with random input; it ends when Colander closes its stdin.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try { Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'win-agent.cs'))) -Language CSharp }
catch { [Console]::Out.WriteLine('FAIL ' + $_.Exception.Message.Replace("`r", ' ').Replace("`n", ' ')); exit 1 }
[ColAgent]::Init()
[Console]::Out.WriteLine('READY {}'); [Console]::Out.Flush()
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { [ColPad]::Close(); break }   # Colander went away: unplug the virtual pad
  $id = 0; $r = 'null'; $ok = 'true'
  try {
    $c = ConvertFrom-Json $line; $id = [int]$c.id
    switch ($c.op) {
      'tree'   { $r = '[' + (([ColAgent]::Tree([uint32]$c.root)) -join ',') + ']' }
      'window' { $r = [ColAgent]::Find([long[]]@($c.pids)) }
      'front'  { $r = [string]([ColAgent]::Front([long]$c.win)) }
      'closedialog' { $r = if ([ColAgent]::CloseDialog([long]$c.win)) { 'true' } else { 'false' } }
      'place'  { $r = if ([ColAgent]::Place([long]$c.win, [int]$c.x, [int]$c.y, [int]$c.w, [int]$c.h)) { 'true' } else { 'false' } }
      'layout' { $r = [string]([ColAgent]::Layout()) }
      'setlayout' { $r = if ([ColAgent]::SetLayout([long]$c.hkl)) { 'true' } else { 'false' } }
      'userwatch' { [ColUser]::Start() }
      'useridle' { $r = [string]([ColUser]::Idle()) }
      'focus'  { $r = if ([ColAgent]::Focus([long]$c.win)) { 'true' } else { 'false' } }
      'move'   { [ColAgent]::Move([int]$c.x, [int]$c.y) }
      'button' { [ColAgent]::Button($c.b -eq 'right', [bool]$c.down) }
      'wheel'  { [ColAgent]::Wheel(-[int]$c.dy) }
      'key'    { [ColAgent]::Key([int]$c.vk, [bool]$c.ext, [bool]$c.down) }
      'cpu'    { $r = [string]([ColAgent]::Cpu([long[]]@($c.pids))) }
      'padopen'  { $r = ConvertTo-Json -Compress -InputObject ([ColPad]::Open()) }
      'pad'      { $r = if ([ColPad]::Report([int]$c.b, [int]$c.lt, [int]$c.rt, [int]$c.lx, [int]$c.ly, [int]$c.rx, [int]$c.ry)) { 'true' } else { 'false' } }
      'padclose' { [ColPad]::Close() }
      'mem'    { $r = [string]([ColAgent]::Mem([long[]]@($c.pids))) }
      'wer'    {
        # a crashed program can sit behind the "... has stopped working" dialog of Windows Error Reporting
        $hit = Get-CimInstance Win32_Process -Filter "Name='WerFault.exe' OR Name='WerFaultSecure.exe'" -ErrorAction SilentlyContinue |
          Where-Object { $_.CommandLine -match ('-p\s+' + [int]$c.pid + '(\s|$)') }
        $r = if ($hit) { 'true' } else { 'false' }
      }
      default  { throw ('unknown op ' + $c.op) }
    }
  } catch { $ok = 'false'; $r = (ConvertTo-Json -Compress -InputObject ([string]$_.Exception.Message)) }
  [Console]::Out.WriteLine('{"id":' + $id + ',"ok":' + $ok + ',"r":' + $r + '}'); [Console]::Out.Flush()
}
