# Security policy

## Supported versions

The 1.0.x release line receives security fixes.

## Security boundary

DSH Switch runs under the signed-in Windows account and does not request elevation. Patched Mode executes code from the extension installed in the selected profile with that account's file and process permissions. Use Patched Mode only with extensions you trust.

Switch sends no telemetry. The app checks GitHub for a release only when you select **Check for updates** in Settings. A diagnostic ZIP is saved locally when you choose to export it.

## Report a vulnerability

Report suspected vulnerabilities privately through [GitHub Security Advisories](https://github.com/tacitkiln/dsh-switch/security/advisories/new). This is the only security reporting channel. Include the affected version, steps to reproduce and impact. Remove private paths and credentials from any supporting material.
