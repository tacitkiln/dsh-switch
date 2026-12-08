# Contributing

## Development setup

Use Windows x64 with Node.js 22 (22.12 or later in the 22.x line), npm and 7-Zip on PATH. Packaging also uses the Windows .NET Framework 4.x C# compiler. From the project root, install the locked dependencies and prepare the matching Electron runtime before running the isolated tests.

```powershell
npm ci
node node_modules/electron/install.js
npm run check
npm run test:unit
npm run test:shell
```

The tests create temporary profiles and synthetic DSH installations under `.scratch/`. Use those fixtures for development and bug reproductions. For a packaging change, also run `npm run build:win` and then `npm run test:artifact` to verify the installer and portable ZIP.

## Pull requests

Describe the change, its user-visible effects and the checks you ran. Keep private paths, account names, credentials, raw logs, local profiles and build artifacts out of commits and attachments. For a bug report, review any exported diagnostic ZIP before sharing it.

For suspected vulnerabilities, use [GitHub private vulnerability reporting](https://github.com/tacitkiln/dsh-switch/security/advisories/new).
