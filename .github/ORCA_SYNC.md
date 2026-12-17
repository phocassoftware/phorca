# Syncing Orca into Phorca

**Sync Orca release** runs daily at 00:23 UTC. It selects the
highest stable desktop release (`vX.Y.Z`) from `stablyai/orca` published at
least 72 hours earlier. Drafts, prereleases and mobile versions are excluded.
GitHub may delay scheduled runs.

The workflow maintains one open PR into Phorca's default branch (`main`) on
`codex/AI-101-orca-release-sync`. It starts from Phorca and continues from the
pending branch, including manual fixes. Maintainers review and merge the PR.

## How a release is merged

[`config/orca-upstream.json`](../config/orca-upstream.json) records the last
integrated desktop tag and its full commit SHA. The action verifies the tag
against Orca and checks that the commit is in Phorca's history. A missing or
incorrect record needs manual investigation before the sync can proceed.

Orca releases can diverge. A change made only for an earlier release can look
like a Phorca customization if Git picks an older shared ancestor. The sync
uses the recorded release as the explicit base for `git merge-tree`, then
records the new release in the same commit. Its first parent is the previous
Phorca tip and its second parent is the new Orca commit.

## Reviewing a sync PR

The generated **Phorca review** section compares the fork against Orca at both
ends of the PR. It links to the release comparison and the full fork diff.
Counts exclude workflows and the release record. Expand a file to see lines
changed in Phorca that also appear in the old or new fork patch. These excerpts
cannot establish authorship. Use the links for context, binary files, deletions
and large diffs. Keep review notes outside the `orca-sync` markers.

New PRs open ready for review. Scheduled runs continue updating the open PR.
Set `ORCA_SYNC_PAUSED=true` to hold it steady during review. Manual runs can
still update it. The action runs no AI and applies the same policy to Codex
and Claude.

## Single-workflow policy

Phorca keeps only `sync-orca-release.yml` in `.github/workflows/`. Other upstream
workflows are intentionally removed, not archived or guarded with fork-specific
conditions. Git history retains them if a maintainer later chooses to restore one.

Use this sync for upstream updates: it restores the entire workflow directory
from Phorca's default branch, excluding upstream workflow additions, edits and
deletions. It also keeps the exact test paths in
[`config/phorca-retired-tests.json`](../config/phorca-retired-tests.json) deleted,
resolving upstream modify/delete conflicts on those paths before checking for
other conflicts. Direct upstream merges do not have either protection.

The retirement list covers selected `config/scripts/` test suites at exact paths,
including their recorded upstream relocations, not whole directories or every
test with the same suffix. Unrelated upstream additions are not automatically
excluded. Keep every listed file deleted on Phorca's default branch; retire
another test by deleting it and adding its exact path through review. To restore
one, remove its entry and restore the test through review.

This workflow opens or updates a source-sync PR. It does not publish Phorca
builds or run PR, build, deployment or security-check workflows. Retiring mixed
test suites also removes their remaining script, build and runtime coverage.
Production scripts, surviving tests and `.test.ts` files continue merging
upstream changes normally; surviving tests remain available locally, not as
automatic PR gates.

New sync PRs request recorded local verification commands, results and any
remaining gaps; they do not imply that automatic PR checks ran.

Run the sync regressions locally before changing the update mechanism:

```sh
ORCA_BACKGROUND_LAUNCH=1 pnpm test config/scripts/sync-orca-release.test.mjs config/scripts/sync-orca-release-api.test.mjs --maxWorkers=2
```

## Enable it

1. Keep repository-wide Actions disabled while preparing and merging the
   single-workflow cutover. Do not enable Actions just to inspect the workflows.
2. List registered workflows with
   `gh api repos/phocassoftware/phorca/actions/workflows --paginate`.
   Disable every registered `.github/workflows/` entry except
   `sync-orca-release.yml` using
   `gh workflow disable WORKFLOW_ID --repo phocassoftware/phorca`.
   Leave GitHub-managed Copilot and Dependabot entries alone. Check each command
   succeeds; stop activation on any failure. Old branches and tags retain their
   YAML, so deleting files on `main` alone is insufficient.
3. Merge the cutover through the normal approved PR process. Verify the default
   branch contains only the sync workflow, then recheck the registrations and
   disable any other checked-in workflow discovered after the merge.
4. In **Settings → Actions → General → Workflow permissions**, enable
   **Allow GitHub Actions to create and approve pull requests**, if not already
   allowed. Organization policy must allow it. The workflow grants
   `contents: write` and `pull-requests: write` to the provided `GITHUB_TOKEN`;
   no broader token defaults are needed.
5. Enable sync with
   `gh workflow enable sync-orca-release.yml --repo phocassoftware/phorca`.
   Remove `ORCA_SYNC_PAUSED` or set it to `false` to allow scheduled updates.
6. Enable repository-wide Actions **last**, without broadening the allowed
   action dependencies. Verify only sync is active among checked-in workflows.
7. Run it once from the default branch:
   `gh workflow run sync-orca-release.yml --ref main --repo phocassoftware/phorca`.
   Inspect the job log and resulting PR or no-op explanation; a successful run
   with a skipped sync job is not proof. A manual run does not prove scheduling.

No custom token or repository secret is needed. See
[GitHub's token documentation](https://docs.github.com/en/actions/concepts/security/github_token)
and [PR creation settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository#preventing-github-actions-from-creating-or-approving-pull-requests).
The sync job executes only the script from Phorca's default branch, disables
Git hooks, and does not install dependencies or execute upstream code.

The trusted checkout fetches full history and blobs (`fetch-depth: 0`, no blob
filter). Three-way merges need ancestor and source objects beyond the checked-out
tree; a partial clone can fail with missing-object errors during sync. Keep this
full-object checkout when retrying or reproducing sync locally. Actual source
conflicts still require manual resolution on the update branch.

## Use it

- **Merge with “Create a merge commit.”** Squash/rebase loses the Orca history
  needed to recognize versions already included in Phorca. Enable merge commits
  in the repository settings if necessary. After merging, the next update gets a
  new PR on the same branch; there is only one open sync PR at a time.
- Set repository variable **ORCA_SYNC_PAUSED=true** to pause scheduled updates.
  Remove it or set it to `false` to resume. Manual runs remain available.
- Use **Run workflow** with an optional stable release tag to bypass the
  72-hour wait. A release older than the PR's selected version is not merged,
  even from a divergent upstream branch. Workflow and retired-test policy can
  still be refreshed on an existing PR. Releases already in Phorca need no new PR.
  Always select Phorca's default branch in **Use workflow from**; other branches
  and tags are rejected. The release is chosen with the separate `tag` input.
- Closing an unmerged sync PR pauses scheduled updates until a manual run
  reopens it. If its entire head commit landed through another PR, the next
  release can open a new PR automatically.
- A source conflict stops the run before a push or PR edit, even on the first
  sync. The job summary lists both releases, the Phorca commit, affected paths
  and reproduction commands. Follow [MERGE-CONFLICTS.md](../MERGE-CONFLICTS.md)
  and rerun with the same tag after pushing the resolution.
- Reviewed workflow changes on the pending PR pause further sync updates until
  that PR is merged, so a scheduled run cannot overwrite its CI fixes.
- Review and apply workflow edits separately to Phorca's default branch. The
  next sync refreshes the PR's workflow files from that branch, even if no new
  Orca release is eligible. Upstream workflow additions, edits and deletions are
  all excluded, and conflicts confined to those files do not block updates.
- Listed retired tests remain deleted on new and existing update branches,
  including after later upstream edits to those files. Policy-only refreshes
  also run when the release API returns no eligible candidate, keeping the PR's
  selected-release title/body and upstream source unchanged. Other test files
  merge normally and can still require manual conflict resolution.
- With no eligible release and no existing unmerged sync branch, nothing is
  created. Closing an unmerged PR still pauses scheduled updates; a manual run
  can resume it without waiting for an eligible release.

Review the PR and run relevant local checks before merging. If `main` has
advanced, check that it still merges cleanly. Required reviews still apply.
Updates use force-with-lease so a concurrent human push cannot be overwritten.
No automatic merge is performed.
If pushing an update succeeds but updating its PR details fails, rerun the
failed workflow with the same inputs. It repairs the title and release
description without another push.

## Pause or roll back

`ORCA_SYNC_PAUSED=true` pauses scheduled updates, not manual dispatches. Disable
the sync workflow or repository-wide Actions to stop new runs entirely. Disabling
a workflow does not cancel existing runs; inspect and cancel unwanted queued or
running jobs separately.

If reverting the cutover, disable repository-wide Actions first, then revert the
source change through review. Restore and enable only workflows a maintainer
explicitly chooses; do not enable every workflow restored from Git history.
