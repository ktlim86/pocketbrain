# Change log

## How to write a release

Each GitHub release needs a heading of the form `## vX.Y.Z (date)`. Put that heading above this section. The release workflow copies that section into the GitHub release notes.

When the package version changes, bump these places together:

- `package.json`
- `package-lock.json`
- `plugin.json`
- `.claude-plugin/plugin.json`
- `.claude-plugin/marketplace.json`
- `.cursor-plugin/plugin.json`
- `.cursor-plugin/marketplace.json`
- `src/constants.ts` (`MCP_SERVER_VERSION`)
- `src/schema.ts`
- `README.md`
- this file (`CHANGELOG.md`)

Versions 1.0.0, 1.1.0, and 1.2.0 were never tagged. This file does not reconstruct those notes.
