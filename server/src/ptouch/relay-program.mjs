#!/usr/bin/env node
// Session Hire's Brother relay (ADR 0278).
//
// Runs on a spare computer on the warehouse network, a Raspberry Pi, a Mac or a Windows PC, with Node.js 18 or newer
// and nothing else. It keeps asking the Session Hire app, over the internet, whether there's anything for the Brother
// PT-P900W, and carries the bytes to the printer's address on the network and its answers back. It only ever talks to
// the app it was made by and to the one printer address it's given. Nothing on the network is opened to the internet.
//
//   node session-hire-relay.mjs check 192.168.1.50      ask the printer how it is, from here, without the app
//   node session-hire-relay.mjs 192.168.1.50            run until stopped (Ctrl+C)
//   node session-hire-relay.mjs install 192.168.1.50    run now and whenever this computer starts (as admin: sudo on a
//                                                       Pi or Mac, an administrator's PowerShell on Windows)
//   node session-hire-relay.mjs uninstall               stop it running at start
//
// The app's address and this relay's key are on the next line, put there when Admin › Connections › Brother relay made
// this file. Keep the file to yourself: anyone with it can ask for this relay's printing. Making a new one stops this one.
const SETUP = null // filled in when the app makes the program

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '1.1'
const PATH = '/api/ptouch/relay/next'
const PORT = 9100
const HERE = fileURLToPath(import.meta.url)
const SERVICE = 'session-hire-relay'
const MAC_LABEL = 'ie.sessionhire.relay'
const WINDOWS_TASK = 'Session Hire relay'

let logFile
const log = (...words) => {
  const line = `${new Date().toISOString()} ${words.join(' ')}`
  console.log(line)
  if (logFile) {
    try {
      fs.appendFileSync(logFile, line + '\n')
    } catch {}
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The printer's address as typed: an IP address or a name, perhaps with its own port. */
function printerAt(address) {
  const a = String(address ?? '')
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '')
  if (!a || /\s/.test(a)) return undefined
  const v6 = /^\[(.+)\](?::(\d{1,5}))?$/.exec(a)
  const parts = a.split(':')
  const host = v6 ? v6[1] : parts.length === 2 ? parts[0] : a
  const port = Number((v6 ? v6[2] : parts.length === 2 ? parts[1] : undefined) ?? PORT)
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return undefined
  return { host, port, text: port === PORT ? host : `${host}:${port}` }
}

/** One connection to the printer at a time, its answers kept until read. */
class Printer {
  constructor(at) {
    this.at = at
    this.socket = undefined
    this.kept = Buffer.alloc(0)
    this.wake = undefined
    this.idle = undefined
  }
  open() {
    this.close()
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host: this.at.host, port: this.at.port })
      const fail = (e) => {
        socket.destroy()
        reject(new Error(e?.code === 'ECONNREFUSED' ? 'it refused the connection' : e?.message || 'it did not answer'))
      }
      socket.setTimeout(5000, () => fail(new Error('it did not answer within 5 seconds')))
      socket.once('error', fail)
      socket.once('connect', () => {
        socket.setTimeout(0)
        socket.removeListener('error', fail)
        socket.setNoDelay(true)
        socket.on('error', () => undefined)
        socket.on('data', (chunk) => {
          this.kept = Buffer.concat([this.kept, chunk])
          this.wake?.()
        })
        socket.on('close', () => {
          if (this.socket === socket) this.socket = undefined
          this.wake?.()
        })
        this.socket = socket
        this.kept = Buffer.alloc(0)
        this.touch()
        resolve()
      })
    })
  }
  /** A link left open two minutes with nothing said on it is closed: the app may have gone away mid-print. */
  touch() {
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.close(), 120_000)
  }
  async write(bytes) {
    if (!this.socket) throw new Error('the printer is not open')
    this.touch()
    const socket = this.socket
    await new Promise((resolve, reject) => socket.write(bytes, (e) => (e ? reject(e) : resolve())))
  }
  async read(bytes, timeoutMs) {
    this.touch()
    const until = Date.now() + Math.max(0, Math.min(timeoutMs, 120_000))
    while (this.kept.length < bytes && this.socket && Date.now() < until) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, until - Date.now())
        this.wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
      this.wake = undefined
    }
    const out = this.kept.subarray(0, bytes)
    this.kept = this.kept.subarray(out.length)
    return out
  }
  close() {
    clearTimeout(this.idle)
    const socket = this.socket
    this.socket = undefined
    if (!socket) return
    socket.end()
    setTimeout(() => socket.destroy(), 1000).unref()
  }
}

async function step(printer, op) {
  try {
    if (op.op === 'open') await printer.open()
    else if (op.op === 'write') await printer.write(Buffer.from(op.data, 'base64'))
    else if (op.op === 'read') return { id: op.id, ok: true, data: (await printer.read(op.bytes, op.timeoutMs)).toString('base64') }
    else if (op.op === 'close') printer.close()
    else return { id: op.id, ok: false, error: `This relay doesn't know "${op.op}": download it again from Admin › Connections.` }
    return { id: op.id, ok: true }
  } catch (e) {
    return { id: op.id, ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Asks the app for the next step, does it, and asks again with how it went, for as long as it runs. */
async function relay(at) {
  if (!SETUP) {
    console.error('This copy of the relay has no app address or key in it. Download it from Admin › Connections › Brother relay.')
    process.exit(2)
  }
  const printer = new Printer(at)
  const hello = { name: os.hostname(), printer: at.text, version: VERSION, platform: process.platform }
  const url = new URL(PATH, SETUP.app)
  let answer
  let wait = 2000
  let said = ''
  const say = (words) => {
    if (words !== said) log(words)
    said = words
  }
  log(`Session Hire relay ${VERSION}: ${SETUP.app} to the printer at ${at.text}.`)
  for (;;) {
    let res
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${SETUP.key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ hello, ...(answer ? { answer } : {}) }),
        signal: AbortSignal.timeout(60_000),
      })
    } catch (e) {
      say(`Can't reach the app (${e?.cause?.code || e?.message || e}): trying again.`)
      await sleep(wait)
      wait = Math.min(wait * 2, 60_000)
      continue
    }
    answer = undefined
    if (res.status === 401) {
      say('The app turned this relay away: its key is old. Download the program again from Admin › Connections › Brother relay.')
      await sleep(5 * 60_000)
      continue
    }
    if (res.status === 503) {
      say('The Brother relay is off in the app: waiting for it to be turned on.')
      await sleep(60_000)
      continue
    }
    if (!res.ok) {
      say(`The app answered ${res.status}: trying again.`)
      await sleep(wait)
      wait = Math.min(wait * 2, 60_000)
      continue
    }
    wait = 2000
    say('Connected to the app, waiting for labels.')
    const { op } = await res.json().catch(() => ({}))
    if (op && typeof op.id === 'string') answer = await step(printer, op)
  }
}

/** Asks the printer how it is, from here: the way to know the address is right before the app comes into it. */
async function check(at) {
  const printer = new Printer(at)
  try {
    await printer.open()
  } catch (e) {
    console.log(`Couldn't reach a printer at ${at.text}: ${e.message}. Check its address on its own screen or your router, and that it's on.`)
    process.exit(1)
  }
  await printer.write(Buffer.from([...new Array(200).fill(0), 0x1b, 0x40, 0x1b, 0x69, 0x53]))
  const s = await printer.read(32, 3000)
  printer.close()
  if (s.length < 32 || s[0] !== 0x80) {
    console.log(`Something at ${at.text} took the connection but gave no P-touch status. Is it the printer's address?`)
    process.exit(1)
  }
  const model = { 0x69: 'PT-P900W', 0x6f: 'PT-P900W', 0x70: 'PT-P950NW', 0x71: 'PT-P900' }[s[4]] ?? 'a Brother P-touch'
  const kinds = { 0x00: 'nothing', 0x01: 'laminated tape', 0x03: 'non-laminated tape', 0x11: 'heat-shrink tube (2:1)', 0x17: 'heat-shrink tube (3:1)' }
  const loaded = s[11] ? `${s[10]} mm ${kinds[s[11]] ?? 'tape'}` : 'no cassette'
  const wrong = s[8] || s[9] ? ` It says something needs a look (error bytes ${s[8]}, ${s[9]}).` : ''
  console.log(`${model} at ${at.text}, with ${loaded} in it.${wrong} The relay can reach it.`)
}

const run = (cmd, args, quiet = false) => execFileSync(cmd, args, { stdio: quiet ? 'ignore' : 'inherit' })
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Copies itself somewhere that stays, readable only by whoever runs it, and has the computer start it with the printer's address. */
function install(at) {
  const user = process.env.SUDO_USER
  if (process.platform === 'win32') {
    try {
      run('net', ['session'], true)
    } catch {
      console.error('Run this in PowerShell opened as administrator (right-click PowerShell, Run as administrator).')
      process.exit(1)
    }
    const dir = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Session Hire relay')
    fs.mkdirSync(dir, { recursive: true })
    const kept = path.join(dir, path.basename(HERE))
    fs.copyFileSync(HERE, kept)
    // The copy holds the relay's key: only the computer itself and its administrators may read it, whatever the
    // folder lets others do (the two are named by their fixed numbers, the same in every language of Windows).
    try {
      run('icacls', [kept, '/inheritance:r', '/grant:r', '*S-1-5-18:F', '*S-1-5-32-544:F'], true)
    } catch {
      console.log(`Couldn't shut ${kept} to other users of this computer. It holds the relay's key: keep this computer to people you trust.`)
    }
    const task = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Carries labels from the Session Hire app to the Brother printer at ${xml(at.text)}.</Description></RegistrationInfo>
  <Triggers><BootTrigger><Enabled>true</Enabled></BootTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>S-1-5-18</UserId><RunLevel>HighestAvailable</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>
    <StartWhenAvailable>true</StartWhenAvailable>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author"><Exec><Command>${xml(process.execPath)}</Command><Arguments>"${xml(kept)}" ${xml(at.text)} --log "${xml(path.join(dir, 'relay.log'))}"</Arguments></Exec></Actions>
</Task>
`
    const file = path.join(dir, 'task.xml')
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(task, 'utf16le')]))
    run('schtasks', ['/Create', '/TN', WINDOWS_TASK, '/XML', file, '/F'])
    fs.rmSync(file)
    try {
      run('schtasks', ['/End', '/TN', WINDOWS_TASK], true)
    } catch {}
    run('schtasks', ['/Run', '/TN', WINDOWS_TASK])
    console.log(`Installed: it runs now and whenever this computer starts. What it does is written to ${path.join(dir, 'relay.log')}.`)
    console.log('Set this computer never to sleep: Settings › System › Power.')
    return
  }
  if (process.getuid?.() !== 0) {
    console.error(`Run it with sudo: sudo node ${path.basename(HERE)} install ${at.text}`)
    process.exit(1)
  }
  const owner = user && user !== 'root' ? user : undefined
  if (process.platform === 'darwin') {
    const dir = '/usr/local/lib/session-hire-relay'
    fs.mkdirSync(dir, { recursive: true })
    const kept = path.join(dir, path.basename(HERE))
    fs.copyFileSync(HERE, kept)
    fs.chmodSync(kept, 0o600)
    const logPath = '/Library/Logs/session-hire-relay.log'
    fs.appendFileSync(logPath, '')
    if (owner) run('chown', [owner, kept, logPath])
    const plist = `/Library/LaunchDaemons/${MAC_LABEL}.plist`
    fs.writeFileSync(
      plist,
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${MAC_LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(process.execPath)}</string><string>${xml(kept)}</string><string>${xml(at.text)}</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  ${owner ? `<key>UserName</key><string>${xml(owner)}</string>` : ''}
  <key>StandardOutPath</key><string>${logPath}</string>
  <key>StandardErrorPath</key><string>${logPath}</string>
</dict>
</plist>
`
    )
    fs.chmodSync(plist, 0o644)
    try {
      run('launchctl', ['unload', plist], true)
    } catch {}
    run('launchctl', ['load', '-w', plist])
    console.log(`Installed: it runs now and whenever this Mac starts. What it does is written to ${logPath}.`)
    console.log('Set this Mac never to sleep: sudo pmset -a sleep 0 disablesleep 1, and leave its lid open or on power.')
    return
  }
  const dir = '/opt/session-hire-relay'
  fs.mkdirSync(dir, { recursive: true })
  const kept = path.join(dir, path.basename(HERE))
  fs.copyFileSync(HERE, kept)
  fs.chmodSync(kept, 0o600)
  if (owner) run('chown', [owner, kept])
  fs.writeFileSync(
    `/etc/systemd/system/${SERVICE}.service`,
    `[Unit]
Description=Session Hire relay to the Brother printer at ${at.text}
After=network-online.target
Wants=network-online.target

[Service]
ExecStart="${process.execPath}" "${kept}" ${at.text}
Restart=always
RestartSec=10
${owner ? `User=${owner}\n` : ''}
[Install]
WantedBy=multi-user.target
`
  )
  run('systemctl', ['daemon-reload'])
  run('systemctl', ['enable', '--now', SERVICE])
  run('systemctl', ['restart', SERVICE])
  console.log(`Installed: it runs now and whenever this computer starts. To see what it does: journalctl -u ${SERVICE} -f`)
}

function uninstall() {
  if (process.platform === 'win32') {
    try {
      run('schtasks', ['/End', '/TN', WINDOWS_TASK], true)
    } catch {}
    run('schtasks', ['/Delete', '/TN', WINDOWS_TASK, '/F'])
  } else if (process.platform === 'darwin') {
    const plist = `/Library/LaunchDaemons/${MAC_LABEL}.plist`
    try {
      run('launchctl', ['unload', plist], true)
    } catch {}
    fs.rmSync(plist, { force: true })
    fs.rmSync('/usr/local/lib/session-hire-relay', { recursive: true, force: true })
  } else {
    try {
      run('systemctl', ['disable', '--now', SERVICE])
    } catch {}
    fs.rmSync(`/etc/systemd/system/${SERVICE}.service`, { force: true })
    fs.rmSync('/opt/session-hire-relay', { recursive: true, force: true })
  }
  console.log('Taken off: it no longer runs at start.')
}

const args = process.argv.slice(2)
const at = (i) => {
  const a = printerAt(args[i])
  if (!a) {
    console.error(`Give the printer's address on the network, such as: node ${path.basename(HERE)} ${args[0] && i > 0 ? args[0] + ' ' : ''}192.168.1.50`)
    process.exit(2)
  }
  return a
}
const logAt = args.indexOf('--log')
if (logAt >= 0) {
  logFile = args[logAt + 1]
  args.splice(logAt, 2)
}
if (Number(process.versions.node.split('.')[0]) < 18) {
  console.error(`This needs Node.js 18 or newer; this computer has ${process.version}.`)
  process.exit(2)
}
if (args[0] === 'install') install(at(1))
else if (args[0] === 'uninstall') uninstall()
else if (args[0] === 'check') await check(at(1))
else await relay(at(0))
