// Your own game builds, copied to the TV from a desktop for testing
// (tvlauncher-add-game puts them here; the launcher lists them under
// Games > Your games):
//
//   ~/Games/Dev/<id>/tvgame.json   { "name": "Emerald City" }
//   ~/Games/Dev/<id>/...           the exported game
//
// They don't depend on any app: a Linux build runs as is, a Windows build
// (.exe) through umu-run (Proton outside Steam; ships with Bazzite). Each runs
// in a systemd scope of its own, so the shell can tell when it has closed and
// close it, the way it does with a Flatpak app.
const os = require('node:os')
const path = require('node:path')
const { findTarget: findIn } = require('./itchgame.cjs')

const DEV_DIR = path.join(os.homedir(), 'Games/Dev')
// Windows builds share one Wine prefix (their saves and settings live there)
const WINE_PREFIX = path.join(os.homedir(), '.local/share/tvlauncher/dev-wine')
const ID = /^[a-z0-9][a-z0-9-]{0,50}$/

/** What to run for a build: a Linux program first, else a Windows one. */
function findTarget(id, dir = DEV_DIR) {
  if (!ID.test(String(id))) throw new Error('bad game id')
  try {
    return findIn(id, dir)
  } catch (e) {
    if (/not installed/.test(e.message)) throw new Error('that build is no longer on the TV')
    if (/no game program/.test(e.message)) throw new Error('no game program (.x86_64 or .exe) in the build')
    throw e
  }
}

/** The command for a build, in a scope named `unit` (its cgroup ends in `${unit}.scope`). */
function command(target, unit) {
  const scope = ['--user', '--scope', '--collect', '--quiet', `--unit=${unit}`, '--']
  if (target.kind === 'windows') {
    return {
      cmd: 'systemd-run',
      args: [...scope, 'umu-run', target.path],
      env: { GAMEID: 'umu-default', WINEPREFIX: WINE_PREFIX },
    }
  }
  return { cmd: 'systemd-run', args: [...scope, target.path], env: {} }
}

module.exports = { DEV_DIR, WINE_PREFIX, ID, findTarget, command }
