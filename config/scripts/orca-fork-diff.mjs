import { RELEASE_RECORD } from './orca-release-merge.mjs'

async function forkFiles(git, release, ref) {
  const { stdout } = await git([
    'diff',
    '--raw',
    '-z',
    '--no-renames',
    '--no-abbrev',
    release,
    ref,
    '--',
    '.',
    ':(exclude).github/workflows/**',
    `:(exclude)${RELEASE_RECORD}`
  ])
  const entries = stdout.split('\0')
  const files = new Map()
  for (let i = 0; i + 1 < entries.length; i += 2) {
    const [oldMode, mode, , blob] = entries[i].split(' ')
    files.set(entries[i + 1], { oldMode, mode, blob })
  }
  return files
}

// Zero-context hunks let us intersect Phorca edits and fork patches by line number.
async function patch(git, left, right, path) {
  const { stdout } = await git([
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--no-color',
    '-U0',
    '--inter-hunk-context=0',
    left,
    right,
    '--',
    `:(literal)${path}`
  ])
  const lines = []
  let oldLine
  let newLine
  for (const text of stdout.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (hunk) {
      oldLine = Number(hunk[1])
      newLine = Number(hunk[2])
    } else if (oldLine !== undefined && /^[+-]/.test(text)) {
      const added = text.startsWith('+')
      lines.push({ text, added, number: added ? newLine++ : oldLine++ })
    }
  }
  return lines
}

function addedLines(lines) {
  return new Set(lines.filter((line) => line.added).map((line) => line.number))
}

async function changedPatch(git, base, previous, head, target, path, a, b) {
  if (a && b && a.blob === b.blob && a.mode === b.mode) {
    return null
  }
  const oldLines = a ? await patch(git, previous.commit, base, path) : []
  const newLines = b ? await patch(git, target.commit, head, path) : []
  if (
    a &&
    b &&
    a.mode === b.mode &&
    a.oldMode === b.oldMode &&
    oldLines.length &&
    oldLines.length === newLines.length &&
    oldLines.every((line, i) => line.text === newLines[i].text)
  ) {
    return null
  }
  const oldFork = addedLines(oldLines)
  const newFork = addedLines(newLines)
  const edits = await patch(git, base, head, path)
  const isolated = edits.filter((line) => (line.added ? newFork : oldFork).has(line.number))
  const status = !a
    ? 'Added'
    : !b
      ? 'Removed'
      : isolated.length && !isolated.some((line) => line.added)
        ? 'Reduced'
        : 'Changed'
  return { status, lines: isolated.map((line) => line.text) }
}

function sourceLink(url, label, ref, path) {
  const encoded = path
    .split('/')
    .map(encodeURIComponent)
    .join('/')
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')
  return `[${label}](${url}/blob/${ref}/${encoded})`
}

export async function forkReview(git, repo, base, previous, head, target) {
  const before = await forkFiles(git, previous.commit, base)
  const after = await forkFiles(git, target.commit, head)
  const url = `https://github.com/${repo.owner}/${repo.repo}`
  const entries = []
  const counts = new Map()
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const a = before.get(path)
    const b = after.get(path)
    const change = await changedPatch(git, base, previous, head, target, path, a, b)
    if (!change) {
      continue
    }
    counts.set(change.status, (counts.get(change.status) ?? 0) + 1)
    const links = [
      a && a.mode !== '000000' && sourceLink(url, 'before', base, path),
      b && b.mode !== '000000' && sourceLink(url, 'after', head, path)
    ].filter(Boolean)
    const name = path.replace(/[`\r\n]/g, '?')
    const heading = `**${change.status}** \`${name}\`${links.length ? ` · ${links.join(' · ')}` : ''}`
    const diff = change.lines.join('\n').replaceAll('\r', '')
    const fence = '```'
    const details =
      diff && diff.length < 6000
        ? `\n\n<details><summary>Fork edits</summary>\n\n${fence}diff\n${diff}\n${fence}\n\n</details>`
        : ''
    entries.push(heading + details)
  }
  const summary = [
    '## Phorca review',
    '',
    `[${previous.tag} → ${target.tag}](https://github.com/stablyai/orca/compare/${previous.commit}..${target.commit}) · [All fork changes](${url}/compare/${target.commit}...${head})`,
    '',
    `Files differing from Orca · ${before.size} before, ${after.size} after (excluding workflows and the release record). Fork patches changed in Phorca · ${entries.length}.`,
    'Excerpts show lines unique to the fork that changed from the base to this draft. Check the source links for context, deletions and large or binary patches.'
  ]
  if (counts.size) {
    summary.push('', Array.from(counts, ([status, count]) => `${status} ${count}`).join(' · '))
  }
  let budget = 40000
  for (const entry of entries) {
    if (entry.length > budget) {
      summary.push('More paths omitted. See the full fork comparison above.')
      break
    }
    summary.push('', entry)
    budget -= entry.length + 2
  }
  return summary.join('\n').replaceAll('<!-- orca-sync:', '&lt;!-- orca-sync:')
}
