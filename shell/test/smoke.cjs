// Quick checks that run without Electron or a TV: `npm run check`.
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { parseVdf } = require('../lib/steam.cjs')
const { supportsGamepad } = require('../lib/store.cjs')
const { VALID_ID } = require('../lib/flatpak.cjs')

const acf = parseVdf(`"AppState"
{
	"appid"		"413150"
	"name"		"Stardew Valley"
	"UserConfig" { "language" "english" }
}`)
assert.equal(acf.AppState.appid, '413150')
assert.equal(acf.AppState.name, 'Stardew Valley')
assert.equal(acf.AppState.UserConfig.language, 'english')

const lib = parseVdf(`"libraryfolders" { "0" { "path" "/home/me/.local/share/Steam" "apps" { "413150" "123" } } "1" { "path" "/mnt/games/SteamLibrary" } }`)
assert.equal(lib.libraryfolders['1'].path, '/mnt/games/SteamLibrary')

assert.equal(supportsGamepad({ supports: [{ type: 'control', value: 'gamepad' }] }), true)
assert.equal(supportsGamepad({ supports: null }), false)

assert.ok(VALID_ID.test('tv.plex.PlexHTPC'))
assert.ok(VALID_ID.test('com.moonlight_stream.Moonlight'))
assert.ok(!VALID_ID.test('--help'))
assert.ok(!VALID_ID.test('foo; rm -rf /'))

// listSteamGames against a fake Steam folder
const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'steam-'))
fs.mkdirSync(path.join(fake, '.local/share/Steam/steamapps'), { recursive: true })
fs.writeFileSync(path.join(fake, '.local/share/Steam/steamapps/appmanifest_413150.acf'), '"AppState" { "appid" "413150" "name" "Stardew Valley" }')
fs.writeFileSync(path.join(fake, '.local/share/Steam/steamapps/appmanifest_1493710.acf'), '"AppState" { "appid" "1493710" "name" "Proton Experimental" }')
process.env.HOME = fake
delete require.cache[require.resolve('../lib/system.cjs')]
delete require.cache[require.resolve('../lib/steam.cjs')]
const games = require('../lib/steam.cjs').listSteamGames()
assert.deepEqual(games.map((g) => g.name), ['Stardew Valley'])

// display: the TV's real wlr-randr output (Nov 1) — prefers 1360x768, offers 1080p
const display = require('../lib/display.cjs')
const tvRandr = `DP-3 "LG Electronics LG TV 0x01010101 (DP-3 via HDMI)"
  Make: LG Electronics
  Model: LG TV
  Serial: 0x01010101
  Physical size: 1600x900 mm
  Enabled: yes
  Modes:
    1360x768 px, 60.014999 Hz (preferred, current)
    1920x1080 px, 60.000000 Hz
    1920x1080 px, 60.000000 Hz
    1920x1080 px, 59.939999 Hz
    1920x1080 px, 30.000000 Hz
  Position: 0,0
  Transform: normal
  Scale: 1.000000
  Adaptive Sync: disabled
`
const outs = display.parseOutputs(tvRandr)
assert.equal(outs.length, 1)
assert.equal(outs[0].name, 'DP-3')
assert.equal(outs[0].enabled, true)
assert.equal(outs[0].modes.length, 5)
assert.equal(outs[0].modes[0].current, true)
assert.equal(display.pickMode(outs[0].modes).text, '1920x1080@60.000000Hz')
assert.ok(display.SCALES.includes(display.DEFAULT_SCALE))

// Steam games are found by SteamAppId in their environment
const steamproc = require('../lib/steamproc.cjs')
assert.equal(steamproc.envMatches('HOME=/x\0SteamAppId=204360\0SteamGameId=204360\0', '204360'), true)
assert.equal(steamproc.envMatches('SteamAppId=2043600\0', '204360'), false)
assert.equal(steamproc.envMatches('', '204360'), false)
assert.deepEqual(steamproc.gamePids('0'), [])
assert.deepEqual(steamproc.gamePids('abc'), [])
{
  // a real child process with the variable is found, and quitGame ends it
  const { spawnSync, spawn: sp } = require('node:child_process')
  const child = sp('sleep', ['30'], { env: { ...process.env, SteamAppId: '999999001' } })
  spawnSync('sleep', ['0.2'])
  assert.deepEqual(steamproc.gamePids('999999001'), [child.pid])
  steamproc.quitGame('999999001', 100)
  spawnSync('sleep', ['0.3'])
  assert.deepEqual(steamproc.gamePids('999999001').filter((p) => p === child.pid && !child.killed && child.exitCode === null && child.signalCode === null), [])
}

// OS update progress, from the TV's real rpm-ostree output
const osu = require('../lib/osupdate.cjs')
{
  const p = { totalMB: 0, doneMB: 0, staging: false }
  const lines = [
    'Pulling manifest: ostree-unverified-registry:ghcr.io/skeddles/tv-os:latest',
    'ostree chunk layers already present: 107',
    'ostree chunk layers needed: 21 (912.2 MB)',
    '[1/21] Fetching ostree chunk 2c4d6f8a0b1c3e5 (450.0 MB)...done',
    '[2/21] Fetching ostree chunk 76b8d77920bf2547531 (12.7 MB)...',
  ]
  lines.forEach((l) => osu.parseLine(l, p))
  assert.equal(Math.round(p.totalMB * 10), 9122)
  assert.equal(p.doneMB, 450)
  assert.equal(osu.percentOf(p), 49)
  osu.parseLine('[2/21] Fetching ostree chunk 76b8d77920bf2547531 (850 kB)...done', p)
  assert.equal(p.doneMB, 450.85)
  osu.parseLine('Staging deployment...done', p)
  assert.equal(osu.percentOf(p), 100)
  assert.equal(osu.percentOf({ totalMB: 0, doneMB: 0 }), null)
  // the real output has a no-break space before the unit
  const q = { totalMB: 0, doneMB: 0, staging: false }
  osu.parseLine('ostree chunk layers needed: 21 (912.2\u00a0MB)', q)
  osu.parseLine('[1/21] Fetching ostree chunk 84827d5a6a79c1b1568 (49.6\u00a0MB)...done', q)
  assert.equal(Math.round(q.totalMB * 10), 9122)
  assert.equal(q.doneMB, 49.6)
  osu.parseLine('layers already present: 124; layers needed: 4 (612.1\u00a0MB)', (q.totalMB = 0, q))
  assert.equal(q.totalMB, 612.1)
  const st = osu.summarizeStatus(JSON.stringify({ transaction: null, deployments: [{ staged: true, timestamp: 1793563531 }, { booted: true }] }))
  assert.deepEqual(st, { busy: false, staged: { timestamp: 1793563531 } })
  assert.equal(osu.summarizeStatus(JSON.stringify({ transaction: ['upgrade', 'uupd', '/x'], deployments: [] })).busy, true)
}

// The main process of a Flatpak app (process list as seen on the TV with Chrome)
{
  const { pickMain } = require('../lib/appsupport.cjs')
  const chrome = [
    { pid: 11584, comm: 'bwrap', cmdline: '/usr/bin/bwrap --args 160 -- chrome --kiosk', start: 100 },
    { pid: 11591, comm: 'xdg-dbus-proxy', cmdline: '/usr/bin/xdg-dbus-proxy --args=162', start: 100 },
    { pid: 11594, comm: 'bwrap', cmdline: '/usr/bin/bwrap --args 160 -- chrome --kiosk', start: 101 },
    { pid: 11595, comm: 'chrome', cmdline: '/app/extra/chrome --kiosk --start-fullscreen https://www.netflix.com/browse', start: 102 },
    { pid: 11639, comm: 'bwrap', cmdline: '/usr/bin/bwrap --args 73 -- /app/bin/zypak-helper child - /app/extra/chrome --type=zygote', start: 103 },
    { pid: 11650, comm: 'chrome', cmdline: '/app/extra/chrome --type=utility --utility-sub-type=network.mojom.NetworkService', start: 104 },
    { pid: 11660, comm: 'chrome', cmdline: '/app/extra/chrome --type=renderer', start: 105 },
  ]
  assert.equal(pickMain(chrome).pid, 11595)
  const firefox = [
    { pid: 20, comm: 'firefox', cmdline: '/app/lib/firefox/firefox -contentproc -childID 1', start: 60 },
    { pid: 10, comm: 'firefox', cmdline: '/app/lib/firefox/firefox --name org.mozilla.firefox', start: 50 },
  ]
  assert.equal(pickMain(firefox).pid, 10)
  assert.equal(pickMain([{ pid: 1, comm: 'bwrap', cmdline: 'bwrap', start: 1 }]), null)
  const { neverMouse } = require('../lib/appsupport.cjs')
  assert.equal(neverMouse('flatpak:org.libretro.RetroArch'), true)
  assert.equal(neverMouse('flatpak:org.mozilla.firefox'), false)
  assert.equal(neverMouse(undefined), false)
}

// Plex: credentials from plex.ini and items for tiles
{
  const { parseIni, toItem } = require('../lib/plex.cjs')
  const c = parseIni('[General]\nversion=1\n\n[web]\nClientID=abc123\nPlexAuthToken=TOKEN20charsXXXXXXXX\nVolume=100\n')
  assert.deepEqual(c, { token: 'TOKEN20charsXXXXXXXX', playerId: 'abc123' })
  assert.deepEqual(parseIni('[ui]\nPlexAuthToken=nope\n'), { token: '', playerId: '' })
  const ep = toItem({ ratingKey: 42, type: 'episode', grandparentTitle: 'Brooklyn Nine-Nine', title: 'Cheddar', parentIndex: 4, index: 11, thumb: '/library/metadata/42/thumb/1', viewOffset: 780000, duration: 1300000 })
  assert.equal(ep.title, 'Brooklyn Nine-Nine')
  assert.equal(ep.subtitle, 'S4E11 · Cheddar')
  assert.equal(ep.progress, 60)
  assert.equal(ep.image, 'tvapp://plex-image/?path=%2Flibrary%2Fmetadata%2F42%2Fthumb%2F1')
  const movie = toItem({ ratingKey: '7', type: 'movie', title: 'Soul', year: 2020, art: '/library/metadata/7/art/2' })
  assert.equal(movie.subtitle, '2020')
  assert.equal(movie.progress, null)
  const season = toItem({ ratingKey: 9, type: 'season', title: 'Season 1', parentTitle: 'Severance', art: '/library/metadata/8/art/3' })
  assert.equal(season.title, 'Severance')
  assert.equal(season.subtitle, 'Season 1')
}


// ---- itch games: which program to run ----
{
  const itchGame = require('../lib/itchgame.cjs')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'itch-'))
  const game = path.join(tmp, 'my-game')
  fs.mkdirSync(path.join(game, 'data'), { recursive: true })
  const mz = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5000)])
  fs.writeFileSync(path.join(game, 'Game.exe'), mz)
  fs.writeFileSync(path.join(game, 'UnityCrashHandler64.exe'), Buffer.concat([mz, Buffer.alloc(9000)]))
  fs.writeFileSync(path.join(game, 'readme.txt'), 'hi')
  let t = itchGame.findTarget('my-game', tmp)
  assert.equal(t.kind, 'windows')
  assert.equal(path.basename(t.path), 'Game.exe')
  assert.deepEqual(itchGame.flatpakArgs(t).slice(-3), ['--command=wine', 'io.itch.itch', t.path])
  // A Linux build wins over Windows
  fs.writeFileSync(path.join(game, 'data', 'Game.x86_64'), Buffer.concat([Buffer.from([0x7f]), Buffer.from('ELF'), Buffer.alloc(100)]))
  t = itchGame.findTarget('my-game', tmp)
  assert.equal(t.kind, 'linux')
  assert.equal(t.dir, path.join(game, 'data'))
  assert.equal(itchGame.flatpakArgs(t).at(-1), 'io.itch.itch')
  assert.throws(() => itchGame.findTarget('../etc', tmp))
  assert.throws(() => itchGame.findTarget('missing', tmp))
  fs.rmSync(tmp, { recursive: true })
}

// ---- your game builds (~/Games/Dev): which program, and the command ----
{
  const devGame = require('../lib/devgame.cjs')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-'))
  const game = path.join(tmp, 'emerald-city')
  fs.mkdirSync(game)
  fs.writeFileSync(path.join(game, 'EmeraldCity.exe'), Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100)]))
  let t = devGame.findTarget('emerald-city', tmp)
  let c = devGame.command(t, 'tvgame-emerald-city-1')
  assert.equal(c.cmd, 'systemd-run')
  assert.deepEqual(c.args.slice(-3), ['--', 'umu-run', t.path])
  assert.ok(c.args.includes('--unit=tvgame-emerald-city-1'))
  assert.equal(c.env.WINEPREFIX, devGame.WINE_PREFIX)
  fs.writeFileSync(path.join(game, 'EmeraldCity.x86_64'), Buffer.concat([Buffer.from([0x7f]), Buffer.from('ELF'), Buffer.alloc(100)]))
  t = devGame.findTarget('emerald-city', tmp)
  c = devGame.command(t, 'u')
  assert.equal(t.kind, 'linux')
  assert.equal(c.args.at(-1), t.path)
  assert.equal(c.args.at(-2), '--')
  assert.throws(() => devGame.findTarget('../etc', tmp), /bad game id/)
  assert.throws(() => devGame.findTarget('Emerald City', tmp), /bad game id/)
  assert.throws(() => devGame.findTarget('gone', tmp), /no longer on the TV/)
  fs.rmSync(tmp, { recursive: true })
}

// ---- Steam's windows (xwininfo -root -tree output, as seen on the TV) ----
{
  const steamui = require('../lib/steamui.cjs')
  const tree = `
     0xc0001e "Steam": ("steam" "steam")  200x200+0+0  +0+0
     0x1600003 "steamwebhelper": ("steamwebhelper" "Steamwebhelper")  200x200+0+0  +0+0
     0x20000c2 "Steam": ("steamwebhelper" "steam")  960x540+0+0  +0+0
     0x200011f (has no name): ("steamwebhelper" "steam")  118x264+370+66  +370+66`
  assert.equal(steamui.bigPictureOpen(tree), false)
  assert.deepEqual(steamui.desktopWindows(tree), ['0x20000c2'])
  const bp = tree + '\n     0x200009d "Steam Big Picture Mode": ("steamwebhelper" "steam")  960x540+0+0  +0+0'
  assert.equal(steamui.bigPictureOpen(bp), true)
  // no X server here: every window looks gone, so nothing is showing
  assert.equal(steamui.otherWindowShowing(bp), false)
}

// ---- apps start without the launcher's open files ----
{
  const { CLOSE_AND_EXEC } = require('../lib/cleanspawn.cjs')
  const { spawnSync } = require('node:child_process')
  // fd 7 is open (and not close-on-exec) in the shell that starts it; the app must not get it
  const r = spawnSync('sh', ['-c', `exec 7</dev/null; python3 -c '${CLOSE_AND_EXEC.replace(/'/g, `'"'"'`)}' sh -c 'ls /proc/$$/fd'`], {
    encoding: 'utf8',
  })
  const fds = r.stdout.trim().split(/\s+/).map(Number)
  assert.ok(!fds.includes(7), `fd 7 leaked: ${r.stdout} ${r.stderr}`)
  assert.ok(fds.includes(1))
}

// ---- the app's own programs vs games it runs ----
{
  const { isOwnProgram } = require('../lib/appsupport.cjs')
  assert.equal(isOwnProgram('/app/bin/itch\0'), true)
  assert.equal(isOwnProgram('/bin/sh\0/app/bin/itch-run\0'), true)
  assert.equal(isOwnProgram('Z:\\home\\me\\.var\\app\\io.itch.itch\\config\\itch\\apps\\g\\G.exe\0'), false)
  assert.equal(isOwnProgram('/home/me/.var/app/io.itch.itch/config/itch/apps/g/G.x86_64\0'), false)
}

console.log('smoke tests passed')
