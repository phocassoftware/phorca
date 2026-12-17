import { readFileSync } from 'node:fs'
import { fetchRelease, mergeRelease, readRelease, RELEASE_RECORD } from './orca-release-merge.mjs'
import { forkReview } from './orca-fork-diff.mjs'
import { mergeMarkedBlock } from '../../.github/scripts/pr-test-loc-table.mjs'
import { compareDesktopVersions } from './release/publication/create-draft-release.mjs'
import {
  latestStableDesktopRelease,
  parseDesktopStableTag
} from './release/versioning/latest-stable-release.mjs'

export const ORCA_SYNC_BRANCH = 'codex/AI-101-orca-release-sync'
const UPSTREAM = { owner: 'stablyai', repo: 'orca' }
const MINIMUM_AGE_MS = 72 * 60 * 60 * 1000
const BODY_START = '<!-- orca-sync:start -->'
const BODY_END = '<!-- orca-sync:end -->'
// Load the default branch's policy before Git checkout replaces its files.
const RETIRED_TESTS = JSON.parse(
  readFileSync(new URL('../phorca-retired-tests.json', import.meta.url), 'utf8')
)

function validateOverrideTag(tag) {
  if (tag && !parseDesktopStableTag(tag)) {
    throw new Error('Override must be a stable desktop tag: vX.Y.Z.')
  }
}

function isPublishedStableRelease(release) {
  return Boolean(
    parseDesktopStableTag(release?.tag_name ?? '') &&
    !release.draft &&
    !release.prerelease &&
    release.published_at &&
    Number.isFinite(Date.parse(release.published_at))
  )
}

export function selectOrcaRelease(releases, { now = Date.now(), overrideTag = '' } = {}) {
  validateOverrideTag(overrideTag)
  if (overrideTag) {
    const release = releases.find((candidate) => candidate.tag_name === overrideTag)
    if (!isPublishedStableRelease(release)) {
      throw new Error(`No published stable desktop release exists for ${overrideTag}.`)
    }
    return release
  }

  return latestStableDesktopRelease(releases, {
    isEligible: (release) =>
      isPublishedStableRelease(release) && Date.parse(release.published_at) <= now - MINIMUM_AGE_MS
  })
}

function releaseDescription(release, overrideTag, review) {
  const link = `https://github.com/stablyai/orca/releases/tag/${release.tag_name}`
  return `${BODY_START}
## ELI5

Bring Phorca up to [Orca ${release.tag_name}](${link}), retaining Phorca's changes.

## What Changed

The update branch now includes this Orca release, published ${release.published_at}.
${overrideTag ? 'A maintainer selected this release manually, bypassing the 72-hour wait.' : 'This is the highest stable desktop version published at least 72 hours before the check.'}
Phorca's workflow files are retained. Review [Orca's workflow changes](https://github.com/stablyai/orca/tree/${release.tag_name}/.github/workflows) manually.

${review}

## Why

One continuing PR keeps upstream updates reviewable without a separate PR for every release.
Merge with **Create a merge commit** to retain the Orca history needed by later checks.
Resolve any conflicts on this branch; later updates preserve those commits.

## Linked Issue

[AI-101](https://helpphocassoftware.atlassian.net/browse/AI-101)
${BODY_END}

## Visual Proof

Maintainers: attach evidence for any upstream UI changes before merging.

## Testing

No automatic PR checks run in Phorca. Record the commands, results and any remaining verification gaps.

- [ ] Relevant local checks completed and results recorded
- [ ] Phorca managed security controls and both Codex and Claude behavior checked
- [ ] Upstream changes reviewed on relevant platforms, including SSH and folder workspaces

## AI Disclosure

Created by the Orca release sync workflow; no AI model runs in this workflow.

## Review

Maintainer review required; this workflow never merges a PR.

## Agent skill upstream boundary

- [ ] Review upstream changes against docs/reference/agent-skill-sharing-upstream-boundary.md

## Notes

Set the repository variable ORCA_SYNC_PAUSED=true to pause scheduled updates.
Mark this draft ready for review to pause scheduled changes. Closing an unmerged PR also pauses updates.

## Checklist

- [ ] Upstream changes and Phorca customizations reviewed
- [ ] Conflicts resolved and checks completed before merging
`
}

function updatedDescription(previous, next) {
  const nextEnd = next.indexOf(BODY_END) + BODY_END.length
  return previous?.trim()
    ? mergeMarkedBlock(previous, next.slice(0, nextEnd), BODY_START, BODY_END)
    : next
}

export async function syncOrcaRelease({
  github,
  git,
  repo,
  base,
  manual = false,
  overrideTag = '',
  now = Date.now()
}) {
  validateOverrideTag(overrideTag)
  const runGit = async (args, allowedCodes = [0], input) => {
    const result = await git(args, input)
    if (!allowedCodes.includes(result.exitCode)) {
      throw new Error(
        `git ${args[0]} failed (${result.exitCode}): ${result.stderr || result.stdout}`
      )
    }
    return result
  }
  const ancestor = async (older, newer) =>
    (await runGit(['merge-base', '--is-ancestor', older, newer], [0, 1])).exitCode === 0
  const restorePhorcaPolicy = async (source) => {
    await runGit(['rm', '-r', '-f', '--ignore-unmatch', '--', '.github/workflows'])
    if (
      (await runGit(['ls-tree', '--name-only', source, '--', '.github/workflows'])).stdout.trim()
    ) {
      await runGit([
        'restore',
        '--source',
        source,
        '--staged',
        '--worktree',
        '--',
        '.github/workflows'
      ])
    }
    await runGit(['rm', '-f', '--ignore-unmatch', '--', ...RETIRED_TESTS])
  }

  const pulls = await github.paginate(github.rest.pulls.list, {
    ...repo,
    head: `${repo.owner}:${ORCA_SYNC_BRANCH}`,
    state: 'all',
    sort: 'created',
    direction: 'desc',
    per_page: 100
  })
  const openPulls = pulls.filter((pull) => pull.state === 'open')
  if (openPulls.length > 1) {
    throw new Error('More than one Orca sync PR is open; close the duplicates.')
  }
  const baseRef = `refs/remotes/origin/${base}`
  let pull = openPulls[0] ?? pulls[0]
  if (!manual && pull?.state === 'open' && pull.draft === false) {
    return `Updates paused while ${pull.html_url} is ready for review. Convert it to a draft to resume.`
  }
  if (
    pull?.state === 'closed' &&
    !pull.merged_at &&
    pull.head?.sha &&
    (await runGit(['merge-base', '--is-ancestor', pull.head.sha, baseRef], [0, 1, 128]))
      .exitCode === 0
  ) {
    // The release may have landed through a replacement PR.
    pull = null
  }
  if (!manual && pull?.state === 'closed' && !pull.merged_at) {
    return `Updates paused because ${pull.html_url} was closed without merging. Run manually to resume.`
  }

  let releases
  if (overrideTag) {
    try {
      releases = [(await github.rest.repos.getReleaseByTag({ ...UPSTREAM, tag: overrideTag })).data]
    } catch (error) {
      if (error?.status === 404) {
        throw new Error(`No published stable desktop release exists for ${overrideTag}.`, {
          cause: error
        })
      }
      throw new Error(`Looking up Orca ${overrideTag} failed: ${error?.message ?? error}`, {
        cause: error
      })
    }
  } else {
    releases = await github.paginate(github.rest.repos.listReleases, { ...UPSTREAM, per_page: 100 })
  }
  let release = selectOrcaRelease(releases, { now, overrideTag })
  if (!release && (!pull || pull.merged_at)) {
    return 'No stable desktop Orca release is at least 72 hours old.'
  }

  const generatedBodyParts = pull?.body?.split(BODY_START)[1]?.split(BODY_END) ?? []
  const generatedBody = generatedBodyParts[0] ?? ''
  const describedTag =
    /\[Orca ([^\]]+)\]/.exec(generatedBody)?.[1] ??
    /Update Phorca to Orca (\S+)/.exec(pull?.title ?? '')?.[1] ??
    ''
  const describedVersion = parseDesktopStableTag(describedTag)
  const keepNewerRelease =
    release &&
    !pull?.merged_at &&
    describedVersion &&
    compareDesktopVersions(parseDesktopStableTag(release.tag_name), describedVersion) < 0
  if (keepNewerRelease && generatedBodyParts.length < 2) {
    throw new Error(
      `Restore the PR's release markers by running manually with tag ${describedTag}.`
    )
  }

  if ((await runGit(['status', '--porcelain'])).stdout.trim()) {
    throw new Error('Orca sync requires a clean, disposable workflow checkout.')
  }
  const releaseSha = release ? await fetchRelease(runGit, release.tag_name, 'release') : ''
  const remoteRef = `refs/heads/${ORCA_SYNC_BRANCH}`
  const remote = await runGit(['ls-remote', '--exit-code', '--heads', 'origin', remoteRef], [0, 2])
  const expectedHead = remote.stdout.trim().split(/\s+/)[0] ?? ''
  let preserveBranch = false
  if (expectedHead) {
    await runGit(['fetch', '--no-tags', 'origin', `+${remoteRef}:refs/remotes/orca-sync/previous`])
    // Only retire a branch whose entire history is already safely in Phorca.
    preserveBranch = !(await ancestor(expectedHead, baseRef))
  }
  if (!release && !preserveBranch) {
    return 'No stable desktop Orca release is at least 72 hours old.'
  }
  if (keepNewerRelease && !preserveBranch) {
    throw new Error(
      `Restore the update branch for the PR's newer Orca ${describedTag} before syncing.`
    )
  }
  if (preserveBranch) {
    const workflowDiff = await runGit(
      ['diff', '--quiet', baseRef, expectedHead, '--', '.github/workflows'],
      [0, 1]
    )
    const workflowCommit = await runGit([
      'log',
      '-1',
      '--first-parent',
      '--format=%s',
      `${baseRef}..${expectedHead}`,
      '--',
      '.github/workflows'
    ])
    // Only the sync's own workflow snapshots can be replaced while a PR is under review.
    if (
      workflowDiff.exitCode !== 0 &&
      workflowCommit.stdout.trim() &&
      !/^AI-101 (Keep Phorca workflow files during Orca sync|Merge Orca \S+; keep Phorca workflows)$/.test(
        workflowCommit.stdout.trim()
      )
    ) {
      return 'Updates paused to preserve reviewed workflow changes on the update branch. Merge the PR before syncing again.'
    }
  }
  const baseSha = (await runGit(['rev-parse', baseRef])).stdout.trim()
  const source = preserveBranch ? expectedHead : baseSha
  const previous = await readRelease(runGit, baseSha)
  const current = preserveBranch ? await readRelease(runGit, source) : previous
  const version = parseDesktopStableTag(current.tag)
  if (compareDesktopVersions(version, parseDesktopStableTag(previous.tag)) < 0) {
    throw new Error(
      'The pending branch is behind the release on the default branch. Reconcile it before syncing.'
    )
  }
  if (keepNewerRelease && compareDesktopVersions(version, describedVersion) < 0) {
    throw new Error(
      `The update branch no longer contains the PR's Orca ${describedTag}. Run manually with tag ${describedTag} to restore it.`
    )
  }
  const order = release
    ? compareDesktopVersions(parseDesktopStableTag(release.tag_name), version)
    : 0
  if (!preserveBranch && (order <= 0 || (await ancestor(releaseSha, baseRef)))) {
    return `Phorca already includes Orca ${current.tag}.`
  }
  const changed = order > 0
  const target = changed ? { tag: release.tag_name, commit: releaseSha } : current
  const tree = changed
    ? await mergeRelease(runGit, source, current, target, RETIRED_TESTS, pull)
    : null

  await runGit(['config', 'user.name', 'github-actions[bot]'])
  await runGit(['config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com'])
  await runGit(['checkout', '-B', ORCA_SYNC_BRANCH, source])
  if (changed) {
    await runGit(['restore', `--source=${tree}`, '--staged', '--worktree', '--', '.'])
    const record = `${JSON.stringify(target, null, 2)}\n`
    const blob = (await runGit(['hash-object', '-w', '--stdin'], [0], record)).stdout.trim()
    await runGit(['update-index', '--add', '--cacheinfo', '100644', blob, RELEASE_RECORD])
    await runGit(['restore', '--worktree', '--', RELEASE_RECORD])
  }
  await restorePhorcaPolicy(baseRef)
  const policyChanges =
    !changed && (await runGit(['diff', '--cached', '--quiet'], [0, 1])).exitCode !== 0
  if (changed) {
    // merge-tree computes the content only. Keep both real parents for future syncs.
    const snapshot = (await runGit(['write-tree'])).stdout.trim()
    const commit = await runGit([
      'commit-tree',
      snapshot,
      '-p',
      source,
      '-p',
      target.commit,
      '-m',
      `AI-101 Merge Orca ${target.tag}; keep Phorca workflows`
    ])
    await runGit(['checkout', '-B', ORCA_SYNC_BRANCH, commit.stdout.trim()])
  } else if (policyChanges) {
    await runGit(['commit', '-m', 'AI-101 Keep Phorca workflow files during Orca sync'])
  }
  if (changed || policyChanges) {
    await runGit(['diff', '--quiet', baseRef, 'HEAD', '--', '.github/workflows'])
    await runGit([
      'push',
      `--force-with-lease=${remoteRef}:${expectedHead}`,
      'origin',
      `HEAD:${remoteRef}`
    ])
  }

  // The branch record also survives a push followed by a failed metadata update.
  const keepDescription = keepNewerRelease && describedTag === current.tag
  if (release && order < 0 && !keepDescription) {
    const recorded = await github.rest.repos.getReleaseByTag({ ...UPSTREAM, tag: current.tag })
    overrideTag = current.tag
    release = selectOrcaRelease([recorded.data], { overrideTag })
  }
  let description = pull?.body
  if (release && !keepDescription) {
    const forkBase = (await runGit(['merge-base', baseSha, source])).stdout.trim()
    const head = (await runGit(['rev-parse', 'HEAD'])).stdout.trim()
    const review = await forkReview(runGit, repo, forkBase, previous, head, target)
    description = releaseDescription(release, overrideTag, review)
  }
  const title = release ? `AI-101 Update Phorca to Orca ${release.tag_name}` : pull.title
  if (pull && !pull.merged_at) {
    const desiredTitle = keepDescription ? pull.title : title
    const desiredBody =
      !release || keepDescription ? pull.body : updatedDescription(pull.body, description)
    const needsUpdate =
      pull.state === 'closed' ||
      (pull.base?.ref ?? base) !== base ||
      pull.title !== desiredTitle ||
      pull.body !== desiredBody
    if (needsUpdate) {
      await github.rest.pulls.update({
        ...repo,
        pull_number: pull.number,
        state: 'open',
        base,
        title: desiredTitle,
        body: desiredBody
      })
    }
    const outcome = changed || policyChanges || needsUpdate ? 'Updated' : 'Kept'
    if (!release) {
      return `${outcome} ${pull.html_url}; no eligible Orca release, Phorca's workflow and retired-test policy is current.`
    }
    return `${outcome} ${pull.html_url}; the branch includes Orca ${keepDescription ? describedTag : release.tag_name}.`
  }
  const created = await github.rest.pulls.create({
    ...repo,
    head: ORCA_SYNC_BRANCH,
    base,
    title,
    body: description,
    draft: true,
    maintainer_can_modify: true
  })
  return `Created ${created.data.html_url} for Orca ${release.tag_name}.`
}
