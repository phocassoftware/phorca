import { describe, expect, it } from 'vitest'
import { SCHEMA_VERSION } from '../../shared/orca-profiles/constants'
import { parseLocalBuildCompatibility } from '../../shared/remote-runtime/orcad-distribution/local-build-compatibility'
import compatibilityContract from '../../shared/remote-runtime/orcad-distribution/local-build-compatibility-contract.json'
import { LOCAL_BUILD_COMPATIBILITY_CONTRACT } from '../../shared/remote-runtime/orcad-distribution/local-build-compatibility-contract'
import {
  PREVIOUS_DAEMON_PROTOCOL_VERSIONS,
  PROTOCOL_VERSION
} from '../daemon/protocol/daemon-protocol-version'

describe('packaged local build compatibility contract', () => {
  it('stays aligned with runtime state and daemon constants', () => {
    expect(LOCAL_BUILD_COMPATIBILITY_CONTRACT).toEqual(compatibilityContract)
    expect(compatibilityContract).toMatchObject({
      appId: 'com.phocassoftware.phorca',
      stateSchemaVersion: SCHEMA_VERSION,
      readableStateSchemaVersions: [SCHEMA_VERSION],
      daemonProtocolVersion: PROTOCOL_VERSION,
      attachableDaemonProtocolVersions: [...PREVIOUS_DAEMON_PROTOCOL_VERSIONS, PROTOCOL_VERSION]
    })
  })

  it('accepts Phorca local builds but rejects upstream Orca builds', () => {
    const metadata = {
      ...compatibilityContract,
      buildId: '1.2.3-local.1-abc123-arm64',
      version: '1.2.3-local.1',
      commit: 'abc123',
      platform: 'darwin',
      architecture: 'arm64'
    }
    expect(parseLocalBuildCompatibility(metadata)).toEqual(metadata)
    expect(() => parseLocalBuildCompatibility({ ...metadata, appId: 'com.stablyai.orca' })).toThrow(
      'invalid compatibility metadata'
    )
  })
})
