import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const electronBuilderConfig = require('../electron-builder.config.cjs')

// The exact shape app-builder-lib's APP_ASSOCIATE emits: a write to the DEFAULT ("")
// value of Software\Classes\.<ext>. Additive `WriteRegNone ...\OpenWithProgids` must not
// match, or the guard below would be unfalsifiable.
const DEFAULT_HANDLER_WRITE = /WriteRegStr\s+SHELL_CONTEXT\s+"Software\\Classes\\\.[a-z]+"\s+""/i

// The hooks file documents the forbidden line in prose, so match executable script only.
const stripNsisCommentLines = (source) =>
  source
    .split(/\r?\n/)
    .filter((line) => !/^\s*[;#]/.test(line))
    .join('\n')

const readInstallerHooks = () => readFile(electronBuilderConfig.nsis.include, 'utf8')

describe('electron-builder markdown file associations', () => {
  it('registers Phorca Open With entries without taking over existing handlers', async () => {
    const script = stripNsisCommentLines(await readInstallerHooks())

    // A top-level or Windows association generates electron-builder's default-handler write.
    expect(electronBuilderConfig.fileAssociations).toBeUndefined()
    expect(electronBuilderConfig.win.fileAssociations).toBeUndefined()
    expect(script).not.toMatch(DEFAULT_HANDLER_WRITE)
    expect(script).toContain('!define MARKDOWN_PROGID "Phorca.Markdown"')
    expect(script).toContain('!define TABULAR_PROGID "Phorca.Tabular"')
    expect(script).toMatch(
      /WriteRegNone\s+SHELL_CONTEXT\s+"Software\\Classes\\\$\{EXT\}\\OpenWithProgids"/
    )
  })

  it('cleans executable-scoped daemon roots only on real uninstall', async () => {
    const script = stripNsisCommentLines(await readInstallerHooks())
    const cleanup = script.match(
      /!macro customUnInstall\n  \$\{ifNot\} \$\{isUpdated\}\n([\s\S]*?)\n  \$\{endIf\}/
    )?.[1]

    expect(cleanup).toContain('taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"')
    expect(cleanup).toContain('taskkill /F /IM "orca-terminal-daemon.exe"')
    expect(cleanup).toContain('RMDir /r "$LOCALAPPDATA\\${PRODUCT_FILENAME}\\daemon-host"')
    expect(cleanup).toContain('RMDir /r "$LOCALAPPDATA\\${PRODUCT_FILENAME}\\daemon-host-profiles"')
  })
})
