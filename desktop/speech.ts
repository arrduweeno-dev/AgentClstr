import { execFile } from 'node:child_process'
import { join } from 'node:path'

// The PowerShell program is constant. Voice, rate and text are data on stdin.
const script = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $data=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json
  if($data.list) {
    $voices=@($s.GetInstalledVoices() | Where-Object Enabled | ForEach-Object {
      @{name=($_.VoiceInfo.Name+' / '+$_.VoiceInfo.Culture.Name);id=$_.VoiceInfo.Name}
    })
    $json=ConvertTo-Json -InputObject $voices -Compress
    [Console]::Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
  } else {
    $s.SelectVoice([string]$data.voice)
    $s.Rate=[int]$data.rate
    $stream=New-Object System.IO.MemoryStream
    $s.SetOutputToWaveStream($stream)
    $s.Speak([string]$data.text)
    $s.SetOutputToNull()
    [Console]::Write([Convert]::ToBase64String($stream.ToArray()))
  }
} finally { $s.Dispose() }`
function run(value: object, signal?: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const exe = join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    )
    const child = execFile(
      exe,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      { signal, timeout: 120000, maxBuffer: 80e6, windowsHide: true },
      (err, out) =>
        err
          ? reject(Error('Windows Speech unavailable. Check installed desktop voices and PowerShell.'))
          : resolve(Buffer.from(out.trim(), 'base64')),
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(Buffer.from(JSON.stringify(value)).toString('base64'))
  })
}
export async function listVoices(): Promise<{ id: string; name: string }[]> {
  return JSON.parse((await run({ list: true })).toString())
}
export async function speak(text: string, voice: string, rate: number, signal: AbortSignal) {
  if (text.length > 10000 || !Number.isInteger(rate) || Math.abs(rate) > 10)
    throw Error('Use up to 10,000 characters and a Windows rate from −10 to +10.')
  const data = await run({ text, voice, rate }, signal)
  if (data.toString('ascii', 0, 4) !== 'RIFF') throw Error('Windows did not return a WAV recording.')
  return data
}
