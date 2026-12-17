import { parseDesktopStableTag } from './release/versioning/latest-stable-release.mjs'

export const RELEASE_RECORD = 'config/orca-upstream.json'
const UPSTREAM_URL = 'https://github.com/stablyai/orca.git'
const SHA = /^[0-9a-f]{40}$/

export async function fetchRelease(git, tag, name) {
  if (typeof tag !== 'string' || !parseDesktopStableTag(tag)) {
    throw new Error('Expected a stable Orca tag.')
  }
  const ref = `refs/remotes/orca-sync/${name}`
  await git(['fetch', '--no-tags', UPSTREAM_URL, `+refs/tags/${tag}:${ref}`])
  return (await git(['rev-parse', `${ref}^{commit}`])).stdout.trim()
}

export async function readRelease(git, ref) {
  const record = await git(['show', `${ref}:${RELEASE_RECORD}`], [0, 128])
  if (record.exitCode !== 0) {
    throw new Error(
      `Missing ${RELEASE_RECORD} on ${ref}. Verify the last integrated Orca release before syncing.`
    )
  }
  const { tag, commit } = JSON.parse(record.stdout)
  if (
    typeof commit !== 'string' ||
    !SHA.test(commit) ||
    (await fetchRelease(git, tag, 'recorded')) !== commit ||
    (await git(['merge-base', '--is-ancestor', commit, ref], [0, 1])).exitCode !== 0
  ) {
    throw new Error(
      `Verify ${RELEASE_RECORD} on ${ref}. The upstream tag and branch history must match.`
    )
  }
  return { tag, commit }
}

export async function mergeRelease(git, source, previous, target, retired, pull) {
  // Release-only reverts on the old tag must not become permanent Phorca changes.
  const args = [
    'merge-tree',
    '--write-tree',
    '--name-only',
    '--no-messages',
    '-z',
    `--merge-base=${previous.commit}`,
    source,
    target.commit
  ]
  const result = await git(args, [0, 1])
  const [tree, ...paths] = result.stdout.split('\0').filter(Boolean)
  if (!SHA.test(tree) || (result.exitCode && paths.length === 0)) {
    throw new Error('Git could not compute the Orca release merge.')
  }
  const conflicts = paths.filter(
    (path) => !path.startsWith('.github/workflows/') && !retired.includes(path)
  )
  if (conflicts.length) {
    const report = [
      `Orca ${target.tag} conflicts with the update branch. Resolve manually. The remote branch was preserved.`,
      `Previous release: ${previous.tag} (${previous.commit})`,
      `Target release: ${target.tag} (${target.commit})`,
      `Phorca source: ${source}`,
      pull && !pull.merged_at ? `PR: ${pull.html_url}` : 'No update PR yet.',
      '',
      ...conflicts.map((path) => JSON.stringify(path)),
      '',
      'Reproduce in a clean Phorca clone with the source commit available:',
      `git fetch --no-tags ${UPSTREAM_URL} refs/tags/${previous.tag} refs/tags/${target.tag}`,
      `git ${args.filter((arg) => arg !== '-z').join(' ')}`,
      'See MERGE-CONFLICTS.md to finish the merge.'
    ]
    throw new Error(report.join('\n'))
  }
  return tree
}
