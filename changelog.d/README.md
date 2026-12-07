# Changelog fragments

One file per pull request, named `<pull request>-<slug>.md` with a lowercase
slug (`1234-rail-clears-credit.md`). The number is what a release orders the
fragments by, highest first, and two files may not claim the same one.

The body is plain Markdown entries, written as if they were already in
`CHANGELOG.md`: the release splices them under the existing heading, newest
batch on top. `npm test` assembles every pending fragment, so a malformed name
fails the pull request that adds it instead of the release.

This file keeps the directory in the repository: an empty directory is not
tracked, and `scripts/assemble-changelog.mjs` reads it as the input directory.
