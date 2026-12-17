import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createMacBuildCompatibility } = require('./mac-build-compatibility.cjs')

describe('mac build compatibility metadata', () => {
  it('stamps the Phorca app ID into the packaged contract', () => {
    expect(
      createMacBuildCompatibility({
        version: '1.2.3-local.1',
        commit: 'abc123',
        architecture: 'arm64'
      })
    ).toMatchObject({ appId: 'com.phocassoftware.phorca' })
  })
})
