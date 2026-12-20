import { expect, it, onTestFinished, vi } from 'vitest'
import { applyProxyToElectronUpdaterSession } from './lifecycle/electron-updater-proxy-session'
import { beginMacUpdateDownload } from './mac-install/updater-mac-install'
import type * as NudgeCampaign from './nudges/nudge-campaign'
import type * as PrereleaseFeed from './releases/updater-prerelease-feed'
import type { TeamUpdatePolicy } from './releases/updater-release-policy'
import * as updaterSlot from './updater-service-slot'
import { isWindowsBridgeOneHopEnabled } from './windows-bridge-onehop/config'

const {
  appMock,
  autoUpdaterMock,
  nativeUpdaterMock,
  powerMonitorMock,
  fetchNudgeMock,
  openExternalMock
} = await vi.hoisted(async () => {
  // The hoisted mock factory must load EventEmitter before static imports run.
  const { EventEmitter } = await import('node:events')
  const autoUpdater = Object.assign(new EventEmitter(), {
    autoInstallOnAppQuit: true,
    setFeedURL: vi.fn(),
    checkForUpdates: vi.fn<() => Promise<unknown>>().mockResolvedValue(null),
    downloadUpdate: vi.fn(async () => []),
    quitAndInstall: vi.fn()
  })
  return {
    appMock: Object.assign(new EventEmitter(), { isPackaged: true, getVersion: () => '1.0.51' }),
    autoUpdaterMock: autoUpdater,
    nativeUpdaterMock: new EventEmitter(),
    powerMonitorMock: new EventEmitter(),
    fetchNudgeMock: vi.fn(async () => null),
    openExternalMock: vi.fn(async () => {})
  }
})

vi.mock('electron', () => ({
  app: appMock,
  autoUpdater: nativeUpdaterMock,
  powerMonitor: powerMonitorMock,
  session: {
    fromPartition: () => ({
      webRequest: { onBeforeRequest: vi.fn() },
      setProxy: vi.fn().mockResolvedValue(undefined)
    })
  },
  shell: { openExternal: openExternalMock }
}))
vi.mock('./electron-updater-loader', () => ({ loadElectronAutoUpdater: () => autoUpdaterMock }))
vi.mock('./mac-install/macos-shipit-scheduling', () => ({ configureMacShipItScheduling: vi.fn() }))
vi.mock('./mac-install/shipit-leftover-recovery', () => ({
  prepareThisProcessShipItStaging: () => null
}))
vi.mock('./linux-package/linux-update-package-type', () => ({
  getLinuxPackageType: () => 'non-root',
  getLinuxRootPackageType: () => null,
  isExternallyManagedLinuxInstall: () => false
}))
vi.mock('./updater-lifecycle-diagnostics', () => ({ recordUpdaterLifecycle: vi.fn() }))
vi.mock('./releases/updater-changelog', () => ({ fetchChangelog: async () => null }))
vi.mock('./nudges/nudge-campaign', async (original) => ({
  ...(await original<typeof NudgeCampaign>()),
  fetchNudge: fetchNudgeMock
}))
vi.mock('./releases/updater-prerelease-feed', async (original) => ({
  ...(await original<typeof PrereleaseFeed>()),
  fetchNewerReleaseTagsWithReadiness: async () => ({ state: 'ready', tags: ['v1.0.61'] })
}))
vi.mock('../cli/appimage/appimage-copy-pre-extraction', () => ({
  preExtractDownloadedAppImageUpdate: async () => false
}))
vi.mock('./mac-install/macos-update-running-instances', () => ({
  getMacUpdateRunningInstances: async () => []
}))
vi.mock('./lifecycle/serve-supervisor-install-park', () => ({
  parkServeSupervisorsForInstall: async () => ({ kind: 'parked' }),
  commitServeSupervisorPark: async () => {},
  releaseServeSupervisorPark: async () => {}
}))
vi.mock('./lifecycle/updater-installer-session-release', () => ({
  freezeWindowListForInstaller: vi.fn(),
  resumeWindowListAfterInstallerAbort: vi.fn(),
  releaseSessionsForInstaller: () => 0
}))
vi.mock('./update-install-exit-watchdog', () => ({
  armUpdateInstallExitWatchdog: vi.fn(),
  disarmUpdateInstallExitWatchdog: vi.fn()
}))

it('keeps managed desktop updates manual without disabling explicit server updates', async () => {
  vi.stubGlobal('PHORCA_MANAGED_BUILD', true)
  vi.useFakeTimers()
  const platform = process.platform
  onTestFinished(() => {
    beginMacUpdateDownload()
    appMock.removeAllListeners()
    autoUpdaterMock.removeAllListeners()
    nativeUpdaterMock.removeAllListeners()
    powerMonitorMock.removeAllListeners()
    Object.defineProperty(process, 'platform', { value: platform })
    vi.clearAllTimers()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  expect(isWindowsBridgeOneHopEnabled({})).toBe(false)
  expect(isWindowsBridgeOneHopEnabled({ ORCA_WINDOWS_BRIDGE_ONEHOP: '1' })).toBe(false)

  // The service reads the build flag when imported, so load it after stubbing.
  const service = await import('./updater-service')
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  await applyProxyToElectronUpdaterSession({})
  const teamPolicy: TeamUpdatePolicy = { orgIds: ['team'], minimumVersion: '1.0.61' }
  const subscribeToTeamPolicy = vi.fn()
  service.setupAutoUpdater(null, {
    getAutomaticUpdateMode: () => 'auto',
    getTeamUpdatePolicy: () => teamPolicy,
    onTeamUpdatePolicyChanged: subscribeToTeamPolicy
  })

  expect(service.getRemoteServerUpdateSupport()).toEqual({
    installMode: 'interactive',
    automatic: true,
    reason: 'available'
  })
  expect(autoUpdaterMock.autoInstallOnAppQuit).toBe(false)
  expect(subscribeToTeamPolicy).not.toHaveBeenCalled()

  powerMonitorMock.emit('resume')
  appMock.emit('browser-window-focus')
  service.checkForUpdates()
  await vi.advanceTimersByTimeAsync(25 * 60 * 60 * 1000)
  expect(autoUpdaterMock.checkForUpdates).not.toHaveBeenCalled()
  expect(fetchNudgeMock).not.toHaveBeenCalled()
  expect(openExternalMock).not.toHaveBeenCalled()

  service.checkForUpdatesFromMenu()
  await expect(service.listAvailableReleaseBuilds('stable')).resolves.toEqual([])

  service.checkForRemoteServerUpdate('remote-server', { targetTag: 'v1.0.60' })
  await vi.advanceTimersByTimeAsync(0)
  expect(service.getUpdateStatus()).toMatchObject({ state: 'not-available', userInitiated: true })
  expect(autoUpdaterMock.checkForUpdates).not.toHaveBeenCalled()

  autoUpdaterMock.checkForUpdates.mockImplementationOnce(async () => {
    autoUpdaterMock.emit('checking-for-update')
    throw new Error('net::ERR_FAILED')
  })
  service.checkForRemoteServerUpdate('remote-server')
  await vi.advanceTimersByTimeAsync(0)
  expect(service.getUpdateStatus()).toMatchObject({ state: 'error', userInitiated: true })
  // Even a retryable error from an explicit remote check cannot re-arm desktop checks.
  await vi.advanceTimersByTimeAsync(60 * 60 * 1000)
  expect(autoUpdaterMock.checkForUpdates).toHaveBeenCalledTimes(1)

  autoUpdaterMock.checkForUpdates.mockImplementationOnce(async () => {
    autoUpdaterMock.emit('checking-for-update')
    autoUpdaterMock.emit('update-available', { version: '1.0.61' })
  })
  service.checkForRemoteServerUpdate('remote-server')
  await vi.advanceTimersByTimeAsync(0)
  expect(service.getUpdateStatus()).toMatchObject({ state: 'available', version: '1.0.61' })
  updaterSlot.applyAutomaticUpdatesSetting()
  service.downloadUpdate()
  expect(autoUpdaterMock.downloadUpdate).not.toHaveBeenCalled()

  expect(service.downloadRemoteServerUpdate('remote-server').status).toMatchObject({
    state: 'downloading',
    version: '1.0.61'
  })
  expect(autoUpdaterMock.downloadUpdate).toHaveBeenCalledTimes(1)
  autoUpdaterMock.emit('download-progress', { percent: 100 })
  updaterSlot.applyTeamPolicyBeforeQuit()
  expect(autoUpdaterMock.autoInstallOnAppQuit).toBe(false)
  const preventDefault = vi.fn()
  appMock.emit('before-quit', { preventDefault })
  expect(preventDefault).not.toHaveBeenCalled()

  autoUpdaterMock.emit('update-downloaded', { version: '1.0.61', files: [] })
  expect(service.getUpdateStatus()).toMatchObject({ state: 'downloaded', version: '1.0.61' })
  service.quitAndInstall()
  await vi.advanceTimersByTimeAsync(1000)
  expect(autoUpdaterMock.quitAndInstall).not.toHaveBeenCalled()
  expect(service.isQuittingForUpdate()).toBe(false)
  expect(service.isNativeUpdateInstallUnderWay()).toBe(false)

  const install = service.installRemoteServerUpdate('remote-server', { expectedVersion: '1.0.61' })
  expect(install).toEqual({
    accepted: true,
    fromVersion: '1.0.51',
    targetVersion: '1.0.61',
    runtimeId: 'remote-server'
  })
  await vi.advanceTimersByTimeAsync(1000)
  expect(autoUpdaterMock.quitAndInstall).toHaveBeenCalledExactlyOnceWith(true, true)
  expect(updaterSlot.isQuittingForUpdate()).toBe(true)
  expect(updaterSlot.isNativeUpdateInstallUnderWay()).toBe(false)
  nativeUpdaterMock.emit('update-downloaded')
  expect(updaterSlot.isNativeUpdateInstallUnderWay()).toBe(true)
  expect(openExternalMock).toHaveBeenCalledExactlyOnceWith(
    'https://github.com/phocassoftware/phorca-releases/releases'
  )
})
