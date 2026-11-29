import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { runProcessSync } from '@orca/process-host'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
const projectRoot = resolve(import.meta.dirname, '../../../..')
const WINDOWS_LOCK_CODES = ['EBUSY', 'ENOTEMPTY', 'EPERM']

// Windows image/AV locks can outlast exit; retry cleanup then retain temp tree rather than fail launcher assertions.
function removeFixtureTree(path) {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  } catch (error) {
    if (process.platform !== 'win32' || !WINDOWS_LOCK_CODES.includes(error?.code)) {
      throw error
    }
  }
}
// Cold Cargo compile/link exceeds unit timeout on hosted Windows; subsequent cases reuse target output.
function itWindows(name, test) {
  const runner = process.platform === 'win32' ? it : it.skip
  runner(name, { timeout: 300_000 }, test)
}

let sharedLauncherRoot = null
let sharedLauncherPath = null

// Compile once; each launch case gets a private copy so it can own its fixture tree.
beforeAll(() => {
  if (process.platform !== 'win32') {
    return
  }
  sharedLauncherRoot = mkdtempSync(join(tmpdir(), 'orca cli launcher build '))
  sharedLauncherPath = join(sharedLauncherRoot, 'orca.exe')
  const result = runProcessSync({
    program: process.execPath,
    args: ['config/scripts/native-build/windows/build-windows-cli-launcher.mjs'],
    cwd: projectRoot,
    timeoutMs: 300_000
  })
  if (result.code !== 0) {
    throw new Error(`${result.stdout}\n${result.stderr}`)
  }
  copyFileSync(
    join(projectRoot, 'native', 'windows-cli-launcher', '.build', 'orca.exe'),
    sharedLauncherPath
  )
}, 300_000)

afterAll(() => {
  if (sharedLauncherRoot) {
    removeFixtureTree(sharedLauncherRoot)
  }
})

function copySharedLauncher(target) {
  if (!sharedLauncherPath) {
    throw new Error('shared Windows CLI launcher was not built')
  }
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(sharedLauncherPath, target)
}

describe('Windows CLI launcher', () => {
  itWindows('rejects missing and invalid executable identities', () => {
    const appRoot = mkdtempSync(join(tmpdir(), 'phorca invalid launcher identity '))
    try {
      const resourcesPath = join(appRoot, 'resources')
      const launcherPath = join(resourcesPath, 'bin', 'orca.exe')
      const cliPath = join(resourcesPath, 'app.asar.unpacked', 'out', 'cli', 'index.js')
      mkdirSync(dirname(cliPath), { recursive: true })
      copyFileSync(process.execPath, join(appRoot, 'Orca.exe'))
      writeFileSync(cliPath, 'process.exit(0)')
      copySharedLauncher(launcherPath)

      const identityPath = join(resourcesPath, 'app-executable-name.txt')
      for (const identity of [
        null,
        '',
        '../Phorca.exe',
        '..\\Phorca.exe',
        'C:\\Phorca.exe',
        'Phorca',
        'Phorca.exe\0'
      ]) {
        if (identity !== null) {
          writeFileSync(identityPath, identity)
        }
        const result = runProcessSync({ program: launcherPath, args: [] })
        expect(result.code, identity).toBe(1)
        expect(result.stderr, identity).toContain('executable identity')
      }
      writeFileSync(identityPath, 'Missing.exe')
      const result = runProcessSync({ program: launcherPath, args: [] })
      expect(result.code).toBe(1)
      expect(result.stderr).toContain('Unable to locate Missing.exe')
    } finally {
      removeFixtureTree(appRoot)
    }
  })

  itWindows('launches the packaged executable declared by its identity', () => {
    const appRoot = mkdtempSync(join(tmpdir(), 'orca cli launcher '))
    try {
      const resourcesPath = join(appRoot, 'resources')
      const launcherPath = join(resourcesPath, 'bin', 'orca.exe')
      const cliPath = join(resourcesPath, 'app.asar.unpacked', 'out', 'cli', 'index.js')
      mkdirSync(join(resourcesPath, 'bin'), { recursive: true })
      mkdirSync(dirname(cliPath), { recursive: true })
      copyFileSync(process.execPath, join(appRoot, 'Phorca.exe'))
      writeFileSync(join(resourcesPath, 'app-executable-name.txt'), 'Phorca.exe\n', 'utf8')
      writeFileSync(
        cliPath,
        'process.stdout.write(require("node:path").basename(process.execPath))'
      )
      copySharedLauncher(launcherPath)

      const result = runProcessSync({ program: launcherPath, args: [] })
      expect(result.code, result.stderr).toBe(0)
      expect(result.stdout).toBe('Phorca.exe')
    } finally {
      removeFixtureTree(appRoot)
    }
  })
})
