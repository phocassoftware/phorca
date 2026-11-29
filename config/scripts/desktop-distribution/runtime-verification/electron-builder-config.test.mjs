import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const electronBuilderConfig = require('../../../electron-builder.config.cjs')

describe('electron-builder config', () => {
  it('packages Phorca under its local-build identity without renaming the Windows executable', () => {
    const contract = require('../../../../src/shared/remote-runtime/orcad-distribution/local-build-compatibility-contract.json')
    expect(electronBuilderConfig.productName).toBe('Phorca')
    expect(electronBuilderConfig.appId).toBe('com.phocassoftware.phorca')
    expect(contract.appId).toBe('com.phocassoftware.phorca')
    expect(electronBuilderConfig.win.executableName).toBe('Orca')
  })
})
