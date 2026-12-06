# Release setup

The package repository is `noldor/eslint-plugin-graphql`; npm is
`@noldor/eslint-plugin-graphql`. Development uses branches from current `master`,
English Conventional Commits, independent review and ordinary merge commits.

Require `Quality` and `PR title` on `master`, an up-to-date branch and resolved
discussions. Block force pushes and branch deletion; allow no bypass actors.
`Quality` requires all Node.js 22/24/26 and ESLint 9/10 test jobs, a Betterleaks
scan of the publication commit range, and an npm lockfile audit. Use only
ordinary merge commits. Follow the workspace `AGENTS.md` policy for enabling
auto-merge immediately after opening the PR; the required checks still gate merging.

The initial empty master commit is only the PR base. After the first reviewed PR
is merged and master passes Quality, publish the first package version (0.0.1)
using the npm account's normal authenticated CLI flow. Never paste credentials
into repository files. This initial publication requires npm login/2FA.

After first publication, configure npm trusted publishing for GitHub Actions:
owner `noldor`, repository `eslint-plugin-graphql`, workflow
`quality-and-release.yml`. The release job requests `id-token: write`; npm CLI
11.19 supports OIDC. A scoped `NPM_TOKEN` secret is an optional alternative.
Then set the repository Actions variable `NPM_PUBLISH_ENABLED` to `true` and
dispatch the workflow on master to establish/verify the initial tag.

Create the trusted publisher immediately before its first automated publication.
npm expires a new connection if it has not published successfully within two days.
If its status is Expired, delete it and create a replacement with the same owner,
repository and workflow filename, enabling `npm publish`, then rerun Release.

Only checked master revisions release. Tags are immutable: initial v0.0.1, then
Conventional Commit SemVer increments (feat=minor, breaking=major, otherwise patch).
Publication sets the manifest version to the derived tag without committing a
version bump. On retry, the existing tag is reused; an already published npm
version must have the exact checked `gitHead`. Published versions are never
overwritten. Rerun the master workflow after correcting credentials or publisher
configuration. If master has advanced, do not publish the old workflow checkout.

npm can accept a publication before its version becomes visible to registry reads.
Release makes up to 30 fresh verification requests, with a 10-second request timeout
and 10 seconds between attempts. An available version with a different `gitHead`
fails immediately. The release job has a 10-minute overall timeout.

Verify installation from the registry with strict peer and engine checks before
updating consumers. The test jobs replay the lockfile with
`npm ci --strict-peer-deps --engine-strict --ignore-scripts --no-audit`.
The release job publishes the same checked revision with lifecycle scripts
disabled. `npm run check` tests the rules and verifies the npm archive allowlist. The
archive contains package.json, LICENSE, README.md, src/*.js and docs/*.md.

References: [npm trusted publishers](https://docs.npmjs.com/trusted-publishers/),
[publishing](https://docs.npmjs.com/cli/v11/commands/npm-publish/).
