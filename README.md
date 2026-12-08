<div align="center">
  <img src="./assets/icons/icon.png" alt="DSH Switch" width="88" height="88" />
  <h1>DSH Switch</h1>
  <p><strong>Official mode for daily work, Patched mode on demand — a dual-mode launcher and recovery companion for DeepSeek Harness on Windows</strong></p>

  <p>
    <a href="https://github.com/tacitkiln/dsh-switch/releases"><img src="https://img.shields.io/github/v/release/tacitkiln/dsh-switch?display_name=tag&style=flat&color=2F81F7" alt="Release" height="20" /></a>
    <a href="https://github.com/tacitkiln/dsh-switch/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tacitkiln/dsh-switch/ci.yml?branch=main&style=flat&label=CI" alt="CI" height="20" /></a>
    <img src="https://img.shields.io/badge/Windows-x64-30363D?style=flat" alt="Windows x64" height="20" />
    <a href="./LICENSE"><img src="https://img.shields.io/github/license/tacitkiln/dsh-switch?style=flat&color=30363D" alt="MIT License" height="20" /></a>
  </p>

  <p>
    <strong>English</strong> ·
    <a href="./docs/i18n/README.zh-CN.md">简体中文</a> ·
    <a href="./docs/i18n/README.fr.md">Français</a> ·
    <a href="./docs/i18n/README.ru.md">Русский</a> ·
    <a href="./docs/i18n/README.es.md">Español</a>
  </p>

  <p>
    <a href="https://github.com/tacitkiln/dsh-switch/releases/latest"><img src="https://img.shields.io/badge/Download%20Latest-Windows%20x64-2F81F7?style=for-the-badge" alt="Download Latest" height="28" /></a>
    &nbsp;
    <a href="#quick-start"><img src="https://img.shields.io/badge/Quick%20Start-3%20Steps-24292F?style=for-the-badge" alt="Quick Start" height="28" /></a>
  </p>

  <br />

  <p>
    <img src="./docs/assets/screenshot-home.png" alt="DSH Switch Home view" width="440" />
  </p>
</div>

---

## Why DSH Switch?

If you use [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) on Windows, you may run into a practical trade-off:

- **For daily serious work, you want full guardrails**: when working on real repositories or important local files, you want DSH's official safety policies, approval boundaries, and normal updates intact.
- **For specific sessions, you may want deep customization or relaxed limits**: for example, installing a community runtime extension such as `dsh-purge` for custom rulesets, creative writing, NSFW, or unfiltered experimentation.

The problem is that **patching a DSH installation directly is usually all-or-nothing**:

1. **Lowered guardrails stay on all the time**: once patched in place, your client continues running with relaxed boundaries even when you return to routine development or daily work.
2. **Switching back to clean Official mode is tedious**: if you want to test against an unmodified build or run an official update, the original archive has already been altered, often forcing manual cleanup or a full reinstall.
3. **DSH updates can silently break things**: when DSH auto-updates, an older patch may stop matching the new host files, making it hard to tell whether DSH itself broke or the patch drifted.

**DSH Switch keeps Official mode and Patched mode strictly separated so you can switch on demand without polluting your installation.**

- Click **Official DSH** for everyday work: runs your untouched official archive with default guardrails and official auto-updates enabled.
- Click **Patched DSH** when you want your installed extension active: prepares and verifies an isolated image in a separate cache, pauses official auto-updates, and lets you switch back with one click.
- Click **Emergency Recovery** at any time to restore Official mode cleanly.
- **Your personal DSH setup stays untouched**: whichever mode you choose, DSH Switch only toggles the managed patch extension and its corresponding update channel. Your **workspaces, conversation history, other plugins, and personal settings are never modified**.

> **Project scope**: DSH Switch is an independent open-source community utility for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Windows desktop app and is not affiliated with DeepSeek AI. It **does not bundle, embed, or distribute any third-party patches or extensions** — it only manages safe isolation, verification, and recovery for what you have already installed locally.

---

## Official Mode vs. Patched Mode

| Aspect | Official DSH | Patched DSH |
|---|---|---|
| **Best for** | Daily development, important files, official updates | Custom rulesets, creative / NSFW sessions, extension experiments |
| **Original DSH archive** | Launched directly; protected from overwrites | Kept untouched; runs an isolated cached image |
| **Guardrails & managed extension** | Managed patch extension disabled; official defaults restored | Your locally installed compatible extension enabled (runs under your user account) |
| **DSH auto-update** | Enabled as normal | Automatically paused so background updates do not clash with the patched image |
| **Your data & other settings** | Completely untouched (workspaces, chat history, other plugins, preferences) | Completely untouched (workspaces, chat history, other plugins, preferences) |

---

## Key Capabilities

- **One-click switching with optional auto-close**  
  A clean home screen with direct actions (Official DSH / Patched DSH / Emergency Recovery). Enable *"Close Switch after a verified DSH launch"* in Settings to keep your taskbar tidy.
- **8-point pre-flight inspection (fail-closed)**  
  Before modifying or launching anything, Switch verifies active file layout, archive provenance, host identity, extension inputs, image integrity, profile toggle state, update channel, and process visibility. If anything looks inconsistent, it stops and explains why rather than guessing.
- **Extension compatibility & drift report**  
  Inspect detected local extensions (Tier 1 supports the `dsh-purge` family) and see exactly which patch targets matched or missed after a DSH upgrade.
- **Double-layer recovery**  
  Besides one-click **Emergency Recovery**, the installation directory includes offline recovery instructions in 5 languages so you can restore Official DSH manually even without running Switch.
- **Sanitized diagnostic ZIP export**  
  Export a redacted status bundle for troubleshooting or bug reports — contains no conversations, personal files, or private paths.
- **5 built-in languages & safe uninstall**  
  The app UI, error catalog, NSIS setup wizard, and offline recovery guide natively support **English, 简体中文, Français, Русский, and Español**. Uninstalling checks DSH first, restores Official mode when needed, and removes only Switch's own files.

<details>
<summary><strong>Preview: Tools view (8-point verification checklist, storage &amp; compatibility)</strong></summary>
<br />
<p align="center">
  <img src="./docs/assets/screenshot-tools.png" alt="DSH Switch Tools and verification checklist" width="420" />
</p>
</details>

---

<a id="quick-start"></a>
## Quick Start in 3 Steps

### Step 1: Download

Download the latest release from [GitHub Releases](https://github.com/tacitkiln/dsh-switch/releases/latest) (**Windows 10/11 x64** only):

| Package | Best for |
|---|---|
| `DSH-Switch-Setup-1.0.0-win-x64.exe` | **Installer (Recommended)** — per-user install, creates shortcuts, no administrator privileges required |
| `DSH-Switch-1.0.0-win-x64-portable.zip` | **Portable ZIP** — extract to any local folder and run directly |

> **About Windows SmartScreen**  
> Because this is an independent open-source release without a commercial code-signing certificate, Windows SmartScreen may show an "Unknown publisher" prompt on first launch. You can verify the download against `SHA256SUMS.txt` attached to the same release using PowerShell:
>
> ```powershell
> Get-FileHash .\DSH-Switch-Setup-1.0.0-win-x64.exe -Algorithm SHA256
> ```
> Confirm that the printed hash matches `SHA256SUMS.txt` before running.

### Step 2: Confirm your DSH installation

Open **DSH Switch**. It automatically detects standard DSH installations; if DSH is installed in a custom folder, open **Settings → Browse for DSH…** to select it.

### Step 3: Pick a mode and wait for launch verification

- Daily work: click **Official DSH**.
- Extension mode: make sure a compatible extension is installed in DSH, then click **Patched DSH**.
- Need to revert: click **Emergency Recovery**.

> **Expected launch time (please note)**  
> **DSH Switch is not a 0.5-second desktop shortcut — a typical launch takes about 10–15 seconds** (and slightly longer on the very first Patched build or right after a DSH/extension update).  
> That time is spent running four essential safeguards: confirming previous DSH processes have fully exited → completing the 8-point integrity and provenance check → safely switching the isolated layout → launching DSH and waiting for a real startup verification receipt so you never silently land in the wrong mode.

---

## FAQ

<details>
<summary><strong>Will switching modes affect my chat history, workspaces, or other DSH plugins?</strong></summary>

No. In normal operation, DSH Switch only toggles the managed patch extension and adjusts the matching auto-update channel. Your workspaces, conversation history, other installed plugins, and all personal DSH preferences remain completely untouched across mode switches.
</details>

<details>
<summary><strong>Why does launching take 10–15 seconds instead of opening instantly?</strong></summary>

A plain shortcut launches the executable blindly without checking whether files are consistent, locks are clear, or a patch still matches. DSH Switch performs exclusive-lock checks, an 8-item verification pass, safe layout switching, and post-launch startup confirmation every time. When versions haven't changed, it reuses the verified cached image instead of rebuilding.
</details>

<details>
<summary><strong>Do I still need to back up my official <code>app.asar</code> manually?</strong></summary>

No. DSH Switch preserves your verified official archive in a protected vault and performs patched runs against isolated cached images. Offline recovery instructions are also shipped in the install folder as a manual fallback.
</details>

<details>
<summary><strong>How should I upgrade DSH to a newer official release?</strong></summary>

Switch to **Official DSH** first (which keeps official auto-updates enabled), let DSH finish updating, and exit DSH cleanly. The next time you open DSH Switch, it detects the new host version, rebuilds an isolated image from the updated official archive when you choose Patched mode, and reports extension compatibility in the **Tools** view.
</details>

<details>
<summary><strong>Does DSH Switch send telemetry or connect to the internet in the background?</strong></summary>

No. There is zero telemetry and no background networking. The only network request occurs when you explicitly click **Check for updates** in Settings, which queries the GitHub Releases API.
</details>

---

## Security Boundaries

- **No elevation**: installation, daily switching, and uninstallation run strictly with standard user privileges (no UAC prompts).
- **No telemetry**: no usage analytics, background beacons, or personal data uploads.
- **Clear extension boundary**: when you explicitly choose **Patched DSH**, your locally installed extension code runs with your user account's privileges. Only install extensions you trust, and switch back to Official mode for everyday work.
- **Vulnerability reporting**: please do not open public issues for security vulnerabilities. Follow [SECURITY.md](./SECURITY.md) to report privately via GitHub Private Vulnerability Reporting.

---

## Build & Verify from Source

Requirements: **Windows x64**, **Node.js 22+**, and built-in **.NET Framework 4.x (`csc.exe`)**.

```powershell
npm ci
npm run check          # Compliance, 5-locale consistency, and privacy path gates
npm run test:unit      # Unit tests
npm run test:shell     # Electron desktop shell smoke test
npm run build:win      # Build NSIS installer and portable ZIP into dist/
npm run test:artifact  # End-to-end installer, runtime, and uninstall tests
```

---

## License

Released under the [MIT License](./LICENSE).
