import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const configPath = require.resolve('../../../electron-builder.config.cjs')

const MAC_CHANNEL_FLAGS = [
  'ORCA_MAC_HOURLY',
  'ORCA_MAC_DAILY',
  'ORCA_MAC_ADHOC',
  'ORCA_MAC_RELEASE'
]

it.each(['local', ...MAC_CHANNEL_FLAGS])('uses the Phorca bundle ID for %s', (channel) => {
  try {
    for (const flag of MAC_CHANNEL_FLAGS) {
      vi.stubEnv(flag, flag === channel ? '1' : undefined)
    }
    delete require.cache[configPath]
    const config = require(configPath)
    expect(config.mac.appId ?? config.appId).toBe('com.phocassoftware.phorca')
  } finally {
    delete require.cache[configPath]
    vi.unstubAllEnvs()
  }
})
