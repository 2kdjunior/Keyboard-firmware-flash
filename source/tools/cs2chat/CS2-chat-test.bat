@echo off
title Soul HE: does CS2 say when chat is open?
set "SOULBAT=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:SOULBAT); $m='#'+'PS#'; Invoke-Expression $t.Substring($t.IndexOf($m))"
echo.
pause
exit /b
#PS#
# Listens to Counter-Strike 2's own Game State Integration on this PC only (127.0.0.1) and
# writes down when "activity" changes. It sends nothing to the game or the internet, and it
# removes its one settings file from the game's folder when it ends.
$ErrorActionPreference = 'Stop'
$CfgName = 'gamestate_integration_soulhe_chattest.cfg'

function Find-Cs2 {
  if ($env:SOUL_CS2) { return $env:SOUL_CS2 }
  $steam = @()
  foreach ($k in 'HKCU:\Software\Valve\Steam', 'HKLM:\SOFTWARE\WOW6432Node\Valve\Steam') {
    $p = Get-ItemProperty -Path $k -ErrorAction SilentlyContinue
    if ($p.SteamPath) { $steam += $p.SteamPath }
    if ($p.InstallPath) { $steam += $p.InstallPath }
  }
  $libs = @($steam)
  foreach ($s in $steam) {
    $v = [IO.Path]::Combine($s, 'steamapps\libraryfolders.vdf')
    if (Test-Path -LiteralPath $v) {
      foreach ($m in [regex]::Matches([IO.File]::ReadAllText($v), '"path"\s+"([^"]+)"')) { $libs += $m.Groups[1].Value.Replace('\\', '\') }
    }
  }
  foreach ($l in $libs) {
    $c = [IO.Path]::Combine($l, 'steamapps\common\Counter-Strike Global Offensive\game\csgo\cfg')
    if (Test-Path -LiteralPath $c) { return $c }
  }
  return $null
}

# One message from the game: its text, or $null. Always answered, so the game never waits.
function Read-Post($client) {
  try {
    $client.ReceiveTimeout = 1000
    $s = $client.GetStream(); $buf = New-Object byte[] 65536; $all = New-Object IO.MemoryStream
    $end = -1; $need = 0; $head = ''
    while ($all.Length -lt 1000000) {
      $n = $s.Read($buf, 0, $buf.Length)
      if ($n -le 0) { break }
      $all.Write($buf, 0, $n)
      if ($end -lt 0) {
        $head = [Text.Encoding]::ASCII.GetString($all.ToArray()); $end = $head.IndexOf("`r`n`r`n")
        if ($end -ge 0) {
          $m = [regex]::Match($head.Substring(0, $end), '(?im)^content-length:\s*(\d+)')
          if ($m.Success) { $need = [int]$m.Groups[1].Value }
          if ($head.Substring(0, $end) -match '(?im)^expect:\s*100') { $c = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 100 Continue`r`n`r`n"); $s.Write($c, 0, $c.Length) }
        }
      }
      if ($end -ge 0 -and $all.Length -ge $end + 4 + $need) { break }
    }
    $r = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Length: 0`r`nConnection: close`r`n`r`n"); $s.Write($r, 0, $r.Length)
    if ($end -lt 0) { return $null }
    return [Text.Encoding]::UTF8.GetString($all.ToArray(), $end + 4, [int]$all.Length - $end - 4)
  } catch { return $null } finally { $client.Close() }
}

Write-Host ''
Write-Host '  Does CS2 say when chat is open?' -ForegroundColor Cyan
Write-Host ''
$cfg = Find-Cs2
if (-not $cfg) { Write-Host '  CS2 was not found on this PC. Nothing was changed.'; return }
if (-not $env:SOUL_CS2 -and (Get-Process cs2 -ErrorAction SilentlyContinue)) { Write-Host '  CS2 is running. Close it, then start this again. Nothing was changed.'; return }
Write-Host '  This puts one small text file in the CS2 settings folder:'
Write-Host "  $cfg\$CfgName"
Write-Host '  It uses a feature Valve made for this. The file is removed when the test ends.'
Write-Host ''
if (-not $env:SOUL_CS2) { [void](Read-Host '  Press Enter to go on, or close this window to stop') }

$token = [guid]::NewGuid().ToString('N')
$server = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), 0
$server.Start(); $port = $server.LocalEndpoint.Port
$file = Join-Path $cfg $CfgName
$seen = [ordered]@{}; $lines = New-Object Collections.Generic.List[string]; $last = ''; $posts = 0
try {
  $text = "`"Soul HE chat test`"`r`n{`r`n  `"uri`" `"http://127.0.0.1:$port/`"`r`n  `"timeout`" `"1.0`"`r`n  `"buffer`" `"0.0`"`r`n  `"throttle`" `"0.0`"`r`n  `"heartbeat`" `"5.0`"`r`n  `"auth`" { `"token`" `"$token`" }`r`n  `"data`" { `"provider`" `"1`" `"map`" `"1`" `"player_id`" `"1`" `"player_state`" `"1`" }`r`n}`r`n"
  [IO.File]::WriteAllText($file, $text)
  Write-Host ''
  Write-Host '  1. Start CS2 and start a practice match with bots.'
  Write-Host '  2. Press Y, type a few letters, wait two seconds, press Esc. Do it three times.'
  Write-Host '  3. The same with U (team chat). Then open the console and close it.'
  Write-Host '  4. Close CS2. The answer shows here.'
  Write-Host ''
  $wasUp = $false; $look = [DateTime]::UtcNow; $quit = [DateTime]::UtcNow.AddMinutes(30)
  while ([DateTime]::UtcNow -lt $quit) {
    if ($server.Pending()) {
      $body = Read-Post $server.AcceptTcpClient()
      if ($body) {
        $j = $null; try { $j = $body | ConvertFrom-Json } catch { }
        if ($j -and $j.auth.token -eq $token) {
          $posts++
          $a = [string]$j.player.activity; if (-not $a) { $a = 'nothing' }
          if ($a -ne $last) {
            $last = $a; $seen[$a] = 1 + [int]$seen[$a]
            $line = '{0:HH:mm:ss.fff}  {1}' -f [DateTime]::Now, $a
            $lines.Add($line); Write-Host "     $line"
          }
        }
      }
    } else { Start-Sleep -Milliseconds 5 }
    if ([DateTime]::UtcNow -gt $look) {
      $look = [DateTime]::UtcNow.AddSeconds(2)
      if ($env:SOUL_CS2) { $up = -not (Test-Path -LiteralPath (Join-Path $cfg 'stop')) } else { $up = [bool](Get-Process cs2 -ErrorAction SilentlyContinue) }
      if ($up) { $wasUp = $true } elseif ($wasUp) { break }
    }
  }
} finally {
  $server.Stop()
  if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
}

if ($posts -eq 0) { $say = 'NO ANSWER: CS2 never sent anything. Was CS2 started after this window?' }
elseif ($seen['textinput']) { $say = "YES: CS2 says when chat is open ($($seen['textinput']) times)." }
elseif (-not $seen['playing']) { $say = 'NOT TESTED: you were never in a match while this was running.' }
else { $say = 'NO: CS2 sent messages, but never said that chat was open.' }
Write-Host ''
Write-Host "  $say" -ForegroundColor Cyan
$outDir = [Environment]::GetFolderPath('Desktop'); if ($env:SOUL_CS2) { $outDir = $cfg }
$out = Join-Path $outDir 'CS2-chat-test.txt'
[IO.File]::WriteAllText($out, ((@('Soul HE: CS2 chat test', $say, "Messages from CS2: $posts", '') + $lines) -join "`r`n") + "`r`n")
Write-Host "  Saved as $out"
Write-Host '  The settings file is removed from the CS2 folder.'
