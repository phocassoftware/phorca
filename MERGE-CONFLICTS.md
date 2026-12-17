# Merging Orca into Phorca

Keep Phorca close to [upstream Orca](https://github.com/stablyai/orca). Prefer upstream
fixes, features, and structure, then reapply the smallest changes needed for:

1. **Phorca identity and installation safety:** retain the fork's app identity,
   executable/daemon isolation, and protection against installing upstream desktop
   binaries over the fork.
2. **Phorca CI and release operations:** retain the release-sync machinery and the
   minimal configuration needed for Phorca's required checks to pass.
3. **Reviewed Phorca plugins:** retain `phorca-plugins/` and the standalone-package
   quality-check boundary, including PR Guide's configured session-model behavior.

The file map below records those contracts, not permission to preserve every old
implementation. If upstream now provides an equivalent implementation, use it and
remove the redundant fork code. Do not add unrelated features, refactors, or a wider
rebrand while resolving conflicts. Apply the same policy to Codex and Claude.

## Workflow exception: replace, do not merge

**Everything under `.github/workflows/` comes from Phorca's default branch, in full.**
Do not merge individual YAML sections or accept Orca's workflow additions, edits, or
deletions. The resulting directory must exactly match the recorded Phorca source,
including files Phorca has deleted. Review upstream workflow improvements separately
and apply approved changes to Phorca's default branch, not the sync PR.

This exception does **not** cover `.github/scripts/`, `.github/actions/`, or other
CI-related source. Merge those normally, retaining only the fork contracts below.
See [.github/ORCA_SYNC.md](./.github/ORCA_SYNC.md) for the automated sync procedure.

## Procedure for a cloud agent

1. Read [AGENTS.md](./AGENTS.md), this file, and the sync instructions. Inspect the
   working tree and whether a merge is already in progress. Preserve existing human
   changes and conflict resolutions; do not reset, clean, or restart an active merge.
2. Identify the refs explicitly:
   - `origin` is `phocassoftware/phorca`; `upstream` is `stablyai/orca`.
   - Fetch Phorca's default branch and record its immutable commit as
     `<PHORCA_WORKFLOW_SOURCE>`; the current default branch is `main`.
   - Use the job summary's Phorca source as `<PHORCA_BEFORE>`. For a new draft
     this is the recorded default branch tip. Otherwise it is the pending sync
     branch tip. Stop and reassess if the branch has advanced.
   - Read `git show <PHORCA_BEFORE>:config/orca-upstream.json`. Verify the
     previous tag resolves to the recorded commit `<BASE>` and that
     `git merge-base --is-ancestor <BASE> <PHORCA_BEFORE>` succeeds.
   - Use the exact stable desktop tag and commit `<ORCA_TARGET>` in the job
     summary. Fetch both tags using the command in the summary and verify the
     commits. Never substitute upstream main.

3. Inventory Phorca's changes and the incoming release separately. The releases
   may have diverged, so use the recorded release as the base for both diffs.

   ```text
   git diff --name-status <BASE> <PHORCA_BEFORE> -- . ':(exclude).github/workflows/**'
   git diff <BASE> <PHORCA_BEFORE> -- <path>
   git diff <BASE> <ORCA_TARGET> -- <path>
   ```

4. Continue any active merge without replacing staged work. For a new merge use
   a clean, disposable checkout of `codex/AI-101-orca-release-sync` at
   `<PHORCA_BEFORE>`. Create it there if the first sync stopped before opening
   a draft. Run the job summary's `git merge-tree` command. Exit code 1 means a
   conflict. Record the first output line as `<TREE>` and inspect every reported
   path. Stop on any other error.

   ```text
   git merge --no-commit --no-ff -s ours <ORCA_TARGET>
   git restore --source=<TREE> --staged --worktree -- .
   ```

   The first command sets up the two parents. Confirm `MERGE_HEAD` is the target
   before restoring the computed tree. The tree already stages conflict markers
   as file content, so `git status` alone cannot identify unresolved paths.
   Review each conflict against the three commits, including delete/modify and
   binary conflicts. Keep the smallest changes that preserve the contracts below.
   Update `config/orca-upstream.json` with the target `tag` and full `commit`.
   Keep all exact paths from the default branch's
   `config/phorca-retired-tests.json` deleted.

5. Replace the entire workflow tree from the recorded Phorca commit. Remove the
   tracked directory first so delete/modify conflicts cannot block restoration:

   ```text
   git rm -r -f --ignore-unmatch -- .github/workflows
   git restore --source=<PHORCA_WORKFLOW_SOURCE> --staged --worktree -- .github/workflows
   ```

   Run the removal in all cases; run the restore only if the source commit contains
   `.github/workflows/` (check with `git ls-tree -d <PHORCA_WORKFLOW_SOURCE> -- .github/workflows`).
   If it has no workflow directory, leave the directory absent. This is the one
   deliberate whole-directory replacement: remove upstream-only files, not just
   overwrite matching filenames. Workflow-only conflicts are not a reason to take
   upstream workflows.

6. Check both textual conflicts and semantic coupling, including files Git merged
   cleanly. Stage resolved files individually, then run the checks below. Confirm:

   ```text
   git diff --name-only --diff-filter=U
   git diff --cached --check
   git diff --check
   git diff --exit-code <PHORCA_WORKFLOW_SOURCE> -- .github/workflows
   ```

   All must pass; the first must print no paths. Inspect untracked files too.

7. Commit the resolved merge. Verify both parents with `git log -1 --format=%P`.
   Run `pnpm check:changed` before pushing to the sync branch. Preserve reviewer
   commits and never force-push over them. Rerun the sync from the default branch
   with the same release tag to create or refresh the draft. Record local checks
   and remaining gaps in the PR. A maintainer must review and use **Create a
   merge commit** to retain the upstream history.

## Audited fork delta

Snapshot: branch `lfa9603/Resolve-prs` at `243e5218ca`, shared Orca ancestor
`9af6a3d79895a4a9673b3948d32fec4bd4a58b7d`. Excluding workflows, there are
**21 implementation/configuration files, 19 test files, and 5 documentation/instruction
files: 45 files total.** Recompute the inventory for each merge; these counts and
paths are a starting map, not a fixed allowlist.

### 1. App identity and local-build compatibility

- `config/electron-builder.config.cjs`: keep `appId: 'com.phocassoftware.phorca'`
  and the Windows `afterPack` executable-identity writer described below.
- `src/shared/remote-runtime/orcad-distribution/local-build-compatibility-contract.json` and
  `src/shared/remote-runtime/orcad-distribution/local-build-compatibility-contract.ts`: keep the same Phorca app ID
  in both representations. Adopt upstream state-schema and daemon-protocol changes
  together with their runtime constants; do not freeze old protocol numbers.
- Current packaging has `productName: 'Phorca'` and Windows
  `executableName: 'Orca'`. `package.json` still names the package/CLI `orca`;
  macOS uses `Phorca.app`, Linux uses `orca-ide`, and technical identifiers such as
  the `orca` URL scheme and `ORCA_*` environment variables remain upstream names.
  Do not infer a required `Phorca.exe` rename from rebrand fixtures.
- Keep upstream artifact names, links, attribution, signing checks, and release
  infrastructure unless a recorded fork contract requires a change. Do not
  globally replace `Orca`, `orca`, or `stablyai`.
- Keep `config/scripts/orcad-distribution/template/orcad-template-test-fixture.mjs`:
  both installer workflows in `phocassoftware/phorca-releases` import its
  `writeOrcadTemplateTestFixture` helper from the pinned Phorca source.

Companion tests:
`config/scripts/desktop-distribution/runtime-verification/electron-builder-config.test.mjs`,
`config/scripts/desktop-distribution/channel-policy/electron-builder-mac-channel-config.test.mjs`,
`config/scripts/desktop-distribution/macos/mac-build-compatibility.test.mjs`, and
`src/main/local-builds/local-build-compatibility-contract.test.ts`.
Keep generated metadata and its readers aligned; upstream Orca's app ID must remain
incompatible with the fork's local-build contract.

### 2. Windows executable identity, CLI, and daemon host

- `config/scripts/windows-executable-identity.cjs`: retain the packaging-time
  identity file `resources/app-executable-name.txt`, derived from the packager's
  resolved executable name. Validate that the named packaged executable exists;
  do not guess its name from branding text.
- `native/windows-cli-launcher/src/main.rs`: resolve the executable through
  that identity file, require a safe `.exe` basename and an existing file, and
  fail on missing/invalid metadata rather than falling back to a hardcoded
  `Orca.exe` or `Phorca.exe`. Keep direct execution, argument escaping, inherited
  environment handling, and the existing `ELECTRON_RUN_AS_NODE`/CLI contract.
- `src/main/daemon/executable-host/windows/daemon-host-relocation.ts`: scope the Windows runtime copy to
  `%LOCALAPPDATA%\<executable-basename>\daemon-host-profiles\<profile-key>\<version>\`,
  derived from `process.execPath`; keep the existing `userData` fallback. For `Phorca.exe` this
  is the `Phorca` root; for the currently configured `Orca.exe` it is `Orca`.
  Never hardcode either product's root independently of its executable.
- `config/nsis/orca-installer-hooks.nsh`: use
  `$LOCALAPPDATA\${PRODUCT_FILENAME}\daemon-host` and `daemon-host-profiles` for real-uninstall
  cleanup, matching the runtime basename. Keep `${isUpdated}`: an update must not perform
  real-uninstall cleanup. Preserve upstream additive Markdown registration and
  legacy `orca-terminal-daemon.exe` cleanup in the same include.
- Preserve upstream daemon survival and safety: copy the signed executable under
  its original basename, retain required runtime files, stage atomically, and
  preserve hosts when liveness is `live` or `unverifiable`. These are not reasons
  to restore an older fork implementation over upstream fixes.
- `src/main/orcad/browser-providers/orcad-browser-provider.ts`: keep installed Windows Phorca
  candidates before Orca within each of the `LOCALAPPDATA` and `ProgramFiles`
  locations. Retain the Orca fallback and upstream macOS/Linux behavior.
- `config/scripts/desktop-distribution/runtime-verification/smoke-packaged-cli.mjs`: retain the Windows 60-second timeout
  for Defender inspection and cleanup retries for Windows file locks without
  masking the original failure. Other platforms retain their existing timeout.

Companion tests:
`config/scripts/windows-executable-identity.test.mjs`,
`config/scripts/native-build/windows/build-windows-cli-launcher.test.mjs`,
`config/scripts/electron-builder-markdown-associations.test.mjs`,
`src/main/daemon/executable-host/windows/testing/daemon-host-relocation.test.ts`, and
`src/main/orcad/browser-providers/orcad-browser-provider.test.ts`.
Keep rebranded-executable coverage even though the Windows executable is named Orca.
Read and maintain
[Windows daemon-host relocation](./docs/reference/windows-daemon-host-relocation.md)
and [Windows EDR posture](./docs/reference/windows-edr-posture.md) when touching this
boundary. Do not confuse the historical renamed daemon image with current behavior.

### 3. Desktop updates are managed outside the upstream updater

- `electron.vite.config.ts`: keep main-process `PHORCA_MANAGED_BUILD: 'true'`.
  `src/types/build-constants.d.ts` declares the corresponding boolean.
- `src/main/updater/updater-service.ts`: for managed builds, suppress automatic desktop checks,
  downloads, and installation; expose no upstream release-build list and report
  that the app is not quitting for an update. The user-initiated menu check opens
  the Phorca releases page instead. Keep the unmanaged upstream path intact.
- `src/shared/updater/release-channel.ts`: retain
  `PHORCA_RELEASES_URL = 'https://github.com/phocassoftware/phorca-releases/releases'`.
  This binary-download repository is distinct from both the fork's source
  repository and the upstream release source.
- `src/main/releases-page.ts`: open that URL in the system browser. Preserve the
  logged failure and visible error with a manual URL if opening fails.
- `src/main/updater/lifecycle/updater-setup.ts`: retain the `suppressDesktopUpdates` boundary.
  Updater state and event handlers still initialize, but startup/wake/focus
  polling, nudges, and handler-triggered automatic rechecks must not restart
  desktop updates. Do not replace setup with a blanket early return.
- **Do not disable remote/headless-server updates.** Keep the explicit remote
  support/check/download/install APIs and upstream SSH execution ownership.
  If upstream adds new desktop update entry points, apply the same managed-build
  boundary rather than allowing a new path to install Orca over Phorca.

Companion tests: `src/main/releases-page.test.ts` and
`src/main/updater/updater.startup-scheduling.test.ts`. Retain the assertion that remote
update support remains available without desktop polling.

### 4. Release sync and shared release helpers

- `config/scripts/sync-orca-release.mjs` and
  `config/scripts/sync-orca-release-action.mjs`: keep the fork's source-sync
  implementation. Source releases come from `stablyai/orca`; PR operations target
  the executing Phorca repository. Keep these repositories separate.
- Preserve highest-semantic-version selection of published, non-draft,
  non-prerelease desktop `vX.Y.Z` releases at least 72 hours old. Manual tags must
  be validated before Git/API calls and bypass only the age requirement.
- Keep one update PR on `codex/AI-101-orca-release-sync`, preserving manually
  resolved commits on an unmerged update branch. A closed, unmerged PR pauses
  scheduled updates; manual execution can reopen it. Do not downgrade a manually
  selected newer release, even across divergent upstream histories.
- Keep clean-disposable-checkout checks, real merge ancestry, exact expected-head
  force-with-lease protection, and failure without changing the remote branch on
  source conflicts. Preserve PR-body notes outside the generated sync block and
  the retry path when a push succeeds but updating PR metadata fails.
- Keep whole-directory workflow replacement and the final equality check against
  Phorca's base tree. A workflow-only refresh must still work without a newer
  eligible release.
- Preserve the write-token trust boundary: the action runs only from Phorca's
  default branch, uses trusted scripts with Git hooks disabled, and does not
  install dependencies or execute fetched upstream code.
- `config/scripts/release/versioning/latest-stable-release.mjs`: retain strict stable-tag parsing
  (including leading-zero/unsafe-integer rejection), the metadata-preserving
  `latestStableDesktopRelease` selector, and caller-supplied eligibility.
- `config/scripts/release/publication/create-draft-release.mjs`: retain the exported
  `compareDesktopVersions` shared by the selectors/sync. Keep it in this module:
  release-cut restores this file onto older tags. Preserve upstream publication
  behavior and parameterized repositories; sync itself does not publish releases.
- `.github/scripts/pr-test-loc-table.mjs`: retain reusable `mergeMarkedBlock` for
  sync notes alongside upstream's ELI5-aware `mergeLocBlock`. Preserve reviewer
  text and ignore an orphan end marker before the matching start marker.

Companion tests:
`config/scripts/release/versioning/latest-stable-release.test.mjs`,
`config/scripts/sync-orca-release.test.mjs`, and
`config/scripts/sync-orca-release-api.test.mjs`.
Keep exact retired-suite paths, including upstream relocations, in
`config/phorca-retired-tests.json`; do not restore them or exclude whole directories.
Maintain the operational instructions in `.github/ORCA_SYNC.md`.

### 5. CI guard and deterministic runtime test

- `.github/scripts/check-root-directory-entries.mjs`: add `MERGE-CONFLICTS.md`
  to upstream's reviewed root-entry allowlist; retain other approved upstream
  entries and the guard's protections. Do not disable the guard.
  Its former companion suite is retired under the exact-path policy.
- `src/main/runtime/orca-runtime-tests/worktree-scan-cache-ttl.spec.ts`:
  retain upstream's per-repository TTL coverage. Fake Date without advancing
  runtime timers and let fingerprint probes settle before asserting rescans.
  Keep sibling-repository behavior assertions and restore timers afterward.
- `AGENTS.md`: retain the entry-point link to this policy when taking upstream
  instruction updates. This file, the sync guide, and the two Windows references
  above account for the five documentation/instruction files in the inventory.

### 6. Standalone PR Guide plugin

Keep `phorca-plugins/pr-guide/` from the recorded Phorca default branch, including
its configured session model, terminal capability gate, generated runtime bundles,
and behavioral tests. Preserve its `.oxlintrc.json` exclusion and the
`phorca-plugins/` boundary in the changed-code quality classifier; the plugin owns
its build and tests. Run `npm test` from that plugin directory when verifying it.

## Verification before accepting a merge

- Run from the repository root with the existing dependency/install policy.
  Set `ORCA_BACKGROUND_LAUNCH=1` in the runner environment for tests and app
  launches. Never reveal windows or steal desktop focus.
- Run the companion tests for affected groups with
  `pnpm test <test-path> [<test-path> ...]`. The runtime `.spec.ts` fragment is
  imported by `src/main/runtime/orca-runtime.test.ts`; run that entry point,
  not the fragment alone. Run the existing draft-release tests if changing its
  shared comparator/publication code.
- Run `pnpm tc`, `pnpm run check:code-quality:changed`, and the relevant build
  checks. Exercise the built managed-update path: no desktop polling/download/
  install, menu opens the private releases URL, and remote update support remains.
  Tests running without the compile-time flag alone do not prove managed behavior.
- For packaging changes, build the affected platform artifacts and run
  `node config/scripts/desktop-distribution/runtime-verification/smoke-packaged-cli.mjs --app-dir=<unpacked-app-path>`. On Windows,
  verify the emitted executable identity, CLI argument forwarding, daemon copy
  root, and uninstall/update ownership agree. Use isolated CI for installer and
  native-focus checks; do not uninstall the user's running app.
- Preserve SSH, folder-workspace, platform, and mixed-version wire behavior from
  upstream. A desktop-only fork rule must not accidentally disable host behavior.
- Review the resolved fork diff, including cleanly merged files: every retained
  override must serve identity/installation safety or Phorca CI/release operations.
  Require passing final-revision CI. Do not disable checks, weaken behavioral
  assertions, or claim unrun checks passed.
