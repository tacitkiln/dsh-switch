<div align="center">
  <img src="../../assets/icons/icon.png" alt="DSH Switch" width="88" height="88" />
  <h1>DSH Switch</h1>
  <p><strong>日常工作走官方，自由探索切补丁——面向 DeepSeek Harness 的 Windows 双模式隔离启动与恢复工具</strong></p>

  <p>
    <a href="https://github.com/tacitkiln/dsh-switch/releases"><img src="https://img.shields.io/github/v/release/tacitkiln/dsh-switch?display_name=tag&style=flat&color=2F81F7" alt="Release" height="20" /></a>
    <a href="https://github.com/tacitkiln/dsh-switch/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tacitkiln/dsh-switch/ci.yml?branch=main&style=flat&label=CI" alt="CI" height="20" /></a>
    <img src="https://img.shields.io/badge/Windows-x64-30363D?style=flat" alt="Windows x64" height="20" />
    <a href="../../LICENSE"><img src="https://img.shields.io/github/license/tacitkiln/dsh-switch?style=flat&color=30363D" alt="MIT License" height="20" /></a>
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <strong>简体中文</strong> ·
    <a href="./README.fr.md">Français</a> ·
    <a href="./README.ru.md">Русский</a> ·
    <a href="./README.es.md">Español</a>
  </p>

  <p>
    <a href="https://github.com/tacitkiln/dsh-switch/releases/latest"><img src="https://img.shields.io/badge/下载最新版-Windows%20x64-2F81F7?style=for-the-badge" alt="下载最新版" height="28" /></a>
    &nbsp;
    <a href="#quick-start"><img src="https://img.shields.io/badge/快速开始-3%20步上手-24292F?style=for-the-badge" alt="快速开始" height="28" /></a>
  </p>

  <br />

  <p>
    <img src="../assets/screenshot-home.png" alt="DSH Switch 主界面" width="440" />
  </p>
</div>

---

## 为什么需要 DSH Switch？

如果你在 Windows 上使用 [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) 桌面端，可能正面临一个很现实的两难：

- **日常严肃工作时，你需要完整的安全护栏**：操作本地代码库、处理重要文档时，你希望 DSH 保持官方默认的安全策略、审批边界和正常更新，不希望因为一次误操作造成难以挽回的后果。
- **特定场景下，你又想体验深度定制与放宽限制**：比如安装社区的 `dsh-purge` 一类运行时扩展，用于自定义规则集、自由创作或 NSFW 等不受默认策略束缚的实验。

问题是，**直接在安装目录应用补丁往往是「全有或全无」的**：

1. **防护长期降级**：只要补丁装上去，哪怕你切回日常开发和办公，整个客户端依然处在安全边界被大幅放宽的状态下运行。
2. **切回官方太麻烦**：想临时用回干净的官方原版，或者正常升级一次 DSH，发现原始文件已被改写，只能手动清理甚至卸载重装。
3. **版本升级容易翻车**：DSH 一旦自动更新，旧补丁可能静默失效或导致启动异常，出问题时很难分清是 DSH 本身故障还是补丁不匹配。

**DSH Switch 的核心思路很克制：把「官方原版」和「补丁版」彻底隔开，按需切换，绝不互相污染。**

- 日常工作点 **官方 DSH**：使用完好无损的官方原件，恢复默认安全边界与官方更新通道。
- 需要定制/放宽策略时点 **补丁版 DSH**：在独立缓存区准备并验证隔离镜像，自动暂停官方自动更新，用完随时一键切回。
- 任何时候出异常，点 **紧急恢复**：把安装安全还原为官方状态，不留残局。
- **你的个人配置全程不动**：无论切换到哪个模式，DSH Switch 除了切换受管理的补丁扩展启用状态及对应的更新通道外，**不会改动你在 DSH 中的工作区、历史对话、其它插件或任何个人设置**，确保无缝的使用体验。

> **项目定位**：DSH Switch 是面向 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Windows 桌面端的独立开源社区工具，与 DeepSeek AI 无隶属关系。本工具**不内置、不捆绑、也不分发任何第三方补丁或扩展**，仅为你本机已安装的环境提供安全的模式隔离、启动前校验与恢复能力。

---

## 两种模式一览

| 维度 | 官方模式（Official DSH） | 补丁模式（Patched DSH） |
|---|---|---|
| **典型适用场景** | 日常开发、处理重要文件、需要官方更新 | 自定义规则集、自由创作 / NSFW、扩展实验 |
| **官方原始程序文件** | 直接运行，全程受保护不被覆盖 | 保留原件不动，运行独立构建的隔离镜像 |
| **安全边界与扩展** | 停用受管理的补丁扩展，保持官方默认行为 | 启用你本机已安装的兼容扩展（以当前用户权限运行） |
| **DSH 自动更新** | 保持正常启用 | 自动暂停，避免后台静默更新冲坏补丁镜像 |
| **个人数据与其它配置** | 完整保留（工作区、历史对话、其它插件与个人设置均不改动） | 完整保留（工作区、历史对话、其它插件与个人设置均不改动） |

---

## 核心能力

- **按需一键切换，核验后自动退隐**  
  主界面只有最清晰的入口（官方 DSH / 补丁版 DSH / 紧急恢复）。可在设置中开启「经核验启动后自动关闭 Switch」，日常使用不占任务栏。
- **启动前 8 项自动体检（遇疑即停）**  
  每次操作前自动检查：活动文件布局是否冲突、官方原件来源是否可信、宿主版本与镜像是否一致、扩展与依赖是否变化、镜像完整性、配置开关、更新通道、以及 DSH 进程是否已完全退出。只要有一项不满足，立即停止并给出具体原因，绝不盲目覆盖文件。
- **扩展兼容性与漂移面板**  
  在「工具」页直观查看本机检测到的扩展信息（当前第 1 层支持 `dsh-purge` 系列）以及哪些补丁项在当前 DSH 版本中未能匹配，升级排查不再靠猜。
- **双保险恢复机制**  
  除了软件内一键「紧急恢复」，安装目录还随附 5 种语言的离线恢复说明文档。即便彻底卸载或无法打开 Switch，也能照步骤手工把 DSH 还原回官方版。
- **脱敏诊断导出**  
  遇到问题需要求助时，可一键导出诊断 ZIP。仅包含脱敏后的状态摘要，不包含你的对话记录、个人文件或隐私路径。
- **原生 5 语支持 & 安全卸载**  
  界面、错误提示、NSIS 安装向导及离线恢复指南均原生支持 **简体中文 / English / Français / Русский / Español**。卸载 Switch 前会自动检查并优先把 DSH 恢复至官方模式，且只移除 Switch 自身文件。

<details>
<summary><strong>点击预览：「工具」页完整界面（8 项安装核验、存储管理与扩展兼容性）</strong></summary>
<br />
<p align="center">
  <img src="../assets/screenshot-tools.png" alt="DSH Switch 工具与状态检查" width="420" />
</p>
</details>

---

<a id="quick-start"></a>
## 3 步上手

### 第 1 步：下载

前往 [GitHub Releases](https://github.com/tacitkiln/dsh-switch/releases/latest) 获取最新分发包（仅支持 **Windows 10/11 64 位**）：

| 分发包 | 说明 |
|---|---|
| `DSH-Switch-Setup-1.0.0-win-x64.exe` | **安装版（推荐）**——安装到当前用户目录，自动创建快捷方式，无需管理员权限 |
| `DSH-Switch-1.0.0-win-x64-portable.zip` | **便携版**——解压到任意本地目录即可直接运行 |

> **关于 Windows SmartScreen 提示**  
> 本项目为个人开源软件，目前未购买商业代码签名证书，首次运行可能会看到 Windows SmartScreen 的「未知发布者」提示。建议运行前用 PowerShell 核对同版本 Release 中的 `SHA256SUMS.txt`：
>
> ```powershell
> Get-FileHash .\DSH-Switch-Setup-1.0.0-win-x64.exe -Algorithm SHA256
> ```
> 输出结果与 `SHA256SUMS.txt` 一致即可放心运行。

### 第 2 步：确认 DSH 位置

打开 **DSH Switch**，程序会自动定位你电脑上的 DSH 安装目录；如果装在自定义位置，点击 **设置 → 浏览并选择 DSH** 手动指定即可。

### 第 3 步：选择模式并等待启动核验

- 日常使用：点击 **官方 DSH**。
- 启用扩展：确保已在 DSH 中安装兼容扩展，点击 **补丁版 DSH**。
- 异常复原：点击 **紧急恢复**。

> **关于启动耗时（请提前知悉）**  
> **DSH Switch 不是点一下 0.5 秒弹出的普通快捷方式，每次启动通常需要 10～15 秒左右**（首次构建补丁镜像，或 DSH / 扩展刚升级后重建镜像时会稍长一些）。  
> 这十几秒并不是卡顿，而是软件在帮你做四件省不得的事：确认旧进程已彻底释放文件 → 跑完 8 项完整性与来源核验 → 安全切换隔离布局 → 启动 DSH 并等待真实的启动回执，确保你打开的确实是目标模式且没有静默回退。用十几秒换「不覆写原件、不带病启动」，是刻意为之的取舍。

---

## 常见问题

<details>
<summary><strong>切换模式会影响我的历史对话、工作区或其它插件吗？</strong></summary>

不会。正常工作时，DSH Switch 除了切换受管理的补丁扩展启用状态以及对应的自动更新通道外，不会改动 DSH 中的其它任何内容。你的工作区、历史对话、其它已安装插件以及个人设置都会原样保留。
</details>

<details>
<summary><strong>为什么不能像普通快捷方式一样秒开？</strong></summary>

普通快捷方式只负责直接拉起进程，不管当前磁盘上的文件是不是完整、补丁有没有失效、或者是否正处在半切换状态。DSH Switch 每次启动都会先做独占锁检查、8 项状态核验、隔离布局切换以及启动后的实证回执确认，因此常规启动需要 10～15 秒。后续未变更版本时会直接复用已验证的缓存镜像，无需重复构建。
</details>

<details>
<summary><strong>装了 DSH Switch 后，还要不要自己手动备份官方 <code>app.asar</code>？</strong></summary>

不需要手动翻目录拷贝。DSH Switch 会将经过来源校验的官方原件存放在受保护的隔离区，日常切换只操作缓存镜像与受控布局；同时安装目录内附带了离线恢复指南，方便极端情况下脱离软件手工复原。
</details>

<details>
<summary><strong>如何安全地升级 DSH 官方版本？</strong></summary>

先通过 DSH Switch 切回 **官方 DSH**（官方模式下自动更新通道是开启的），正常完成 DSH 更新并退出后，再回到 Switch。Switch 会自动检测到宿主版本变化，下次启动补丁模式时基于新版官方原件重新准备隔离镜像，并在「工具」页展示新版本的扩展兼容性报告。
</details>

<details>
<summary><strong>DSH Switch 会联网或收集我的数据吗？</strong></summary>

不会。全程零遥测、无后台静默联网。唯一会产生网络请求的场景，是你主动在「设置」里点击 **检查更新** 时，程序向 GitHub Releases API 查询是否存在新版本。
</details>

---

## 安全边界

- **零提权**：安装、运行、模式切换与卸载全程以普通用户权限完成，不申请管理员 UAC 权限。
- **零遥测**：不上传使用统计、配置或任何个人内容。
- **风险透明**：当你主动选择「补丁模式」时，你本机已安装的第三方扩展代码会以当前用户权限运行，请确认你信任自己安装的扩展来源，并按场景与日常工作隔离使用。
- **漏洞报告**：如发现安全漏洞，请勿提交公开 Issue，请按 [SECURITY.md](../../SECURITY.md) 通过 GitHub Private Vulnerability Reporting 私密报告。

---

## 从源码构建与验证

环境要求：**Windows x64**、**Node.js 22+**、系统自带 **.NET Framework 4.x (`csc.exe`)**。

```powershell
npm ci
npm run check          # 代码规范、5 语字典一致性与隐私路径门禁
npm run test:unit      # 单元测试
npm run test:shell     # Electron 桌面壳层冒烟测试
npm run build:win      # 构建 NSIS 安装包与便携 ZIP（输出至 dist/）
npm run test:artifact  # 安装包与便携版端到端测试
```

---

## 开源协议

本项目基于 [MIT License](../../LICENSE) 开源。
