<div align="center">

<p align="center"><sub><a href="../../README.md">English</a> · <a href="../../docs/readmes/README.it.md">Italiano</a> · <a href="../../docs/readmes/README.es.md">Español</a> · <a href="../../docs/readmes/README.de.md">Deutsch</a> · <a href="../../docs/readmes/README.fr.md">Français</a> · <a href="../../docs/readmes/README.pt-BR.md">Português (Brasil)</a> · <b>简体中文</b> · <a href="../../docs/readmes/README.ja.md">日本語</a> · <a href="../../docs/readmes/README.ko.md">한국어</a> · <a href="../../docs/readmes/README.ar.md">العربية</a> · <a href="../../docs/readmes/README.tr.md">Türkçe</a></sub></p>

<img src="../../packages/suite-core/branding/kitchen-suite-manager/icon-256.png" width="112" alt="Kitchen Suite">

# Kitchen Suite

**用于制作游戏的自由、开放工具。**<br>
3D 套件、声音、动画、特效、界面和测试：六个各有专长、协同工作的程序，支持 Windows、macOS 和 Linux。

[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0--or--later-5665bf?style=flat-square)](../../LICENSE)
[![Latest release](https://img.shields.io/github/v/release/notomm/kitchen-suite?include_prereleases&sort=semver&style=flat-square&label=release&color=5665bf)](https://github.com/notomm/kitchen-suite/releases)
![Platforms](https://img.shields.io/badge/platforms-Windows%20·%20macOS%20·%20Linux-555?style=flat-square)

<a href="../../docs/DOWNLOAD.md"><img src="https://img.shields.io/badge/Download-Kitchen%20Suite%20Manager-5665bf?style=for-the-badge" alt="下载 Kitchen Suite Manager"></a>
&nbsp;
<a href="../../docs/DOWNLOAD.md#all-programs"><img src="https://img.shields.io/badge/Or%20pick%20one-program-333?style=for-the-badge" alt="所有发布版"></a>
&nbsp;
<a href="#official-plug-ins"><img src="https://img.shields.io/badge/%E6%8F%92%E4%BB%B6-6-333?style=for-the-badge" alt="官方插件"></a>

</div>

<br>

> [!NOTE]
> 本页是用 AI 完成的初步翻译，尚未经过母语人士审校。请以[英文 README](../../README.md) 为准。发现错误？[帮我们改正](../../CONTRIBUTING.md#how-to-translate-kitchen-suite)。

> [!IMPORTANT]
> **Kitchen Suite 正处于公开测试阶段。** 一切都能用，但它还很年轻：到目前为止，这些程序只在一台 Windows 电脑上使用和测试过。
> macOS 和 Linux 版本会在每次改动时自动构建和检查，但实际使用还很少。可能会遇到一些粗糙之处，请告诉我们哪里坏了、哪里令人困惑、
> 你还缺什么：在任意程序中按 **bug** 按钮，或[提交一个 issue](https://github.com/notomm/kitchen-suite/issues)。每一份报告都会让工具变得更好，
> 每一个试用它们的人也是如此。

## 程序

<table>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/whisk.png" width="44" height="42" alt=""></sub> Whisk
面向 Godot、Unreal 和 Blender 的低多边形像素风 3D **模块化套件**。建模、绘制、着色并导出整套关卡套件。<br>
<sub><code>.wsk</code> · <a href="../VIDEOS.md#whisk">▶ 视频</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Whisk">手册</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/pan.png" width="44" height="42" alt=""></sub> Pan
游戏**声音**：音效、语音、生物叫声、MIDI 音乐、录音和完整的混音器。可离线使用。<br>
<sub><code>.pan</code> · <a href="../VIDEOS.md#pan">▶ 视频</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Pan">手册</a> · <a href="#official-plug-ins">插件</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../../docs/images/readme/whisk.webp" alt="Whisk"></td>
<td width="50%" valign="top"><img src="../../docs/images/readme/pan.webp" alt="Pan"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/spatula.png" width="44" height="42" alt=""></sub> Spatula
2D 和 3D **绑定与动画**、自动绑定、重定向、精灵表，以及从视频进行动作捕捉。<br>
<sub><code>.spat</code> · <a href="../VIDEOS.md#spatula">▶ 视频</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Spatula">手册</a> · <a href="#official-plug-ins">插件</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/diffuser.png" width="44" height="42" alt=""></sub> Diffuser
实时**特效**：粒子、液体、气体、着色器、路径追踪，以及面向 Godot 和 Unreal 的渲染。<br>
<sub><code>.dfsr</code> · <a href="../VIDEOS.md#diffuser">▶ 视频</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Diffuser">手册</a> · <a href="#official-plug-ins">插件</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../../docs/images/readme/spatula.webp" alt="Spatula"></td>
<td width="50%" valign="top"><img src="../../docs/images/readme/diffuser.webp" alt="Diffuser"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/colander.png" width="44" height="42" alt=""></sub> Colander
对已编译的游戏和应用进行不含 AI 的**猴子测试**：随机输入、崩溃和卡死报告、视频。<br>
<sub><a href="../VIDEOS.md#colander">▶ 视频</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Colander">手册</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/ladle.png" width="44" height="42" alt=""></sub> Ladle
能在游戏中直接使用的**界面、HUD 和动态设计**：绘制、制作动画、添加着色器和可用的按钮，导出到 Godot、Unreal 和视频。<br>
<sub><code>.ladl</code> · <a href="../VIDEOS.md#ladle">▶ 视频</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Ladle">手册</a> · <a href="#official-plug-ins">插件</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../../docs/images/readme/colander.webp" alt="Colander"></td>
<td width="50%" valign="top"><img src="../../docs/images/readme/ladle.webp" alt="Ladle"></td>
</tr>
</table>

<table>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/kitchen-suite-manager.png" width="44" height="42" alt=""></sub> Kitchen Suite Manager
中枢：**安装、更新和启动**每个程序，切换发布渠道，管理插件，一个主题通用全部。<br>
<sub>可选 · <a href="../VIDEOS.md#kitchen-suite-manager">▶ 视频</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Kitchen-Suite-Manager">手册</a></sub>
</td>
<td width="50%" valign="top"><img src="../../docs/images/readme/manager.webp" alt="Kitchen Suite Manager"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/recipe.png" width="44" height="42" alt=""></sub> Recipe
面向游戏的**脚本语言**，可用文本或节点编写：修改其中一个，另一个随之更新。同一个脚本可在 VS Code、Godot 或 Unreal 中生成 GDScript、C# 或 Unreal C++。它有自己的仓库。<br>
<sub>早期预览 · <code>.recp</code> · <a href="../VIDEOS.md#recipe">▶ 视频</a> · <a href="https://github.com/notomm/recipe/wiki">手册</a> · <a href="https://github.com/notomm/recipe">GitHub</a></sub>
</td>
<td width="50%" valign="top"><img src="../../docs/images/readme/recipe.webp" alt="Recipe"></td>
</tr>
</table>

<br>

<a id="official-plug-ins"></a>

## 官方插件

由同一团队制作的免费扩展。在程序中安装：*首选项 ▸ 插件 ▸ 官方插件*，或通过 Kitchen Suite Manager 安装。

<table>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/character-creator"><img src="https://raw.githubusercontent.com/notomm/character-creator/main/docs/img/preview.webp" alt="Character Creator"></a>

<sub><img src="../images/readme/icons/spatula.png" width="22" height="21" alt=""></sub> [**Character Creator**](https://github.com/notomm/character-creator) <sub>适用于 Spatula</sub><br>
六种风格的角色设计，从动漫到像素精灵，已绑定骨骼，可直接制作动画。
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/spatula-montage"><img src="https://raw.githubusercontent.com/notomm/spatula-montage/main/docs/img/preview.webp" alt="Montage"></a>

<sub><img src="../images/readme/icons/spatula.png" width="22" height="21" alt=""></sub> [**Montage**](https://github.com/notomm/spatula-montage) <sub>适用于 Spatula</sub><br>
在绑定好的角色旁边剪辑视频、标题和声音。
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/diffuser-vjing"><img src="https://raw.githubusercontent.com/notomm/diffuser-vjing/main/docs/img/preview.webp" alt="VJing"></a>

<sub><img src="../images/readme/icons/diffuser.png" width="22" height="21" alt=""></sub> [**VJing**](https://github.com/notomm/diffuser-vjing) <sub>适用于 Diffuser</sub><br>
片段、节点和投影映射，跟随节拍的现场视觉。
</td>
</tr>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-studio"><img src="https://raw.githubusercontent.com/notomm/pan-studio/main/docs/img/amp.jpg" alt="Pan Studio"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**Pan Studio**](https://github.com/notomm/pan-studio) <sub>适用于 Pan</sub><br>
12 种效果、6 款吉他音箱和 14 个可选的录制乐器包。
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-score"><img src="https://raw.githubusercontent.com/notomm/pan-score/main/docs/img/tab.jpg" alt="Score"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**Score**](https://github.com/notomm/pan-score) <sub>适用于 Pan</sub><br>
吉他谱、贝斯谱和钢琴谱，支持 Guitar Pro 文件、PDF，并可将录音转为音符。
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-live"><img src="https://raw.githubusercontent.com/notomm/pan-live/main/docs/img/dj.jpg" alt="DJ / Live"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**DJ / Live**](https://github.com/notomm/pan-live) <sub>适用于 Pan</sub><br>
用于演出的片段与场景、两个 DJ 唱盘和快速采样器。
</td>
</tr>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/ladle-print"><img src="https://raw.githubusercontent.com/notomm/ladle-print/main/docs/img/preview.webp" alt="Print"></a>
</td>
<td colspan="2" valign="middle">

<sub><img src="../images/readme/icons/ladle.png" width="22" height="21" alt=""></sub> [**Print**](https://github.com/notomm/ladle-print) <sub>用于 Ladle</sub><br>
书籍和杂志：十二种现成版式、你的文字和图片、InDesign 文件（<code>.idml</code>），以及用于印刷的 PDF。
</td>
</tr>
</table>

## 跨平台

每个程序都能在 **Windows 10/11（x64）**、**macOS（Apple Silicon）** 和 **Linux（x64）** 上运行，由 GitHub Actions 用同一份代码构建。
每次发布都为每个程序提供：一个 Windows 安装程序（按用户安装，无需管理员权限）和一个便携 .zip，一个 macOS 的 .dmg 和 .zip，
以及 Linux 的 AppImage、.deb 和 .tar.gz。

项目文件双击即可打开，并在资源管理器、访达和 Linux 文件管理器中拥有自己的图标：

<p align="center">
<img src="../../packages/suite-core/branding/file-icons/wsk-128.png" width="64" alt=".wsk">
<img src="../../packages/suite-core/branding/file-icons/pan-128.png" width="64" alt=".pan">
<img src="../../packages/suite-core/branding/file-icons/spat-128.png" width="64" alt=".spat">
<img src="../../packages/suite-core/branding/file-icons/dfsr-128.png" width="64" alt=".dfsr">
<img src="../../packages/suite-core/branding/file-icons/ladl-128.png" width="64" alt=".ladl">
<img src="../../packages/suite-core/branding/file-icons/uitheme-128.png" width="64" alt=".uitheme">
</p>

## Kitchen Suite Manager

像一个创意云应用，但免费且适合离线使用。**它是可选的**：每个程序都可以单独下载、安装和更新。

<table>
<tr>
<td width="50%"><img src="../../docs/images/readme/manager-themes.jpg" alt="主题"></td>
<td width="50%"><img src="../../docs/images/readme/manager-recent.jpg" alt="最近的项目"></td>
</tr>
</table>

- **应用**：安装、更新（或*全部更新*）、打开、验证、修复和卸载每个程序，可选择安装文件夹，并显示占用空间。
- **发布渠道**：稳定版、候选版或测试版，可用于整个套件或单个程序。
- **插件**：所有程序的插件集中在一处，外加官方列表。
- **主题**：与各程序相同的*自定义主题*面板，每个程序的深色和浅色主题，*Default Dark* / *Default Light*（各程序自己的主题），
  以及**将主题应用到整个套件**。每个程序仍可选择自己的主题。
- 每个程序的**最近项目**，显示保存在项目中的预览图。所有偏好设置的**备份 / 恢复**。
- **语言**：为整个套件选择语言（English、Italiano、Español、Deutsch、Français、Português (Brasil)、简体中文、日本語、한국어、العربية、Türkçe），
  或为每个程序单独选择。语言包只需下载一次，所有程序共用。
- 可随开机启动，驻留在系统托盘，在后台检查更新，并可离线使用。

## Godot 风格的开源发布

开发在 `main` 分支上公开进行。发布遵循一个简单的周期，就像 [Godot](https://godotengine.org) 那样：

| 阶段 | 标签 | 在 GitHub 上 | 面向谁 |
|---|---|---|---|
| **dev** | （`main` 上的每次提交） | CI 构建 | 贡献者 |
| **beta** | `v1.1.0-beta.1`、`-beta.2`… | Pre-release | 测试者 |
| **rc** | `v1.1.0-rc.1` | Pre-release | 所有想在发布前帮忙的人 |
| **stable** | `v1.1.0` | **Latest release** | 所有人 |

整个套件共享**一个版本号**（目前是 `1.0.0-beta.1`，见 [`version.json`](../../tools/release/version.json)）。每个程序启动时都会检查其渠道上是否有更新的版本，
并询问：*“有可用的版本 X 更新。要现在安装吗？”*（立即安装 · 稍后 · 跳过此版本）。离线时什么也不会发生，也不会有任何等待。

## 附加组件和官方插件

| | **附加组件** | **插件** |
|---|---|---|
| 是什么 | 你下载的程序**内置**的功能 | 由任何人**单独制作**的扩展 |
| 怎么用 | 在*偏好设置 ▸ 附加组件*中开启 | 在*偏好设置 ▸ 插件*中安装 `.zip`、文件夹或 `.js`，或从**官方列表**中选择 |
| 例子 | Spatula 的 Faber 和 MakeHuman 网格、Diffuser 的 PBR Maker、Pan 的 ElevenLabs | 你自己的工具、特效、导出器 |

官方插件位于各自的仓库中，并列在 [`plugins-registry.json`](../../plugins-registry.json) 里；每个程序和 Manager 都可以安装它们。
如何制作和发布插件：[docs/PLUGINS.md](../../docs/PLUGINS.md)。

## 参与贡献

Kitchen Suite 是公开构建的，欢迎各种帮助：问题报告、修复、翻译、插件。

- **你会说其他语言吗？** 除英语外的每种语言都是用 AI 生成的初稿，正等待母语人士。改正几个词就是很好的第一次贡献：
  请参阅[如何翻译 Kitchen Suite](../../CONTRIBUTING.md#how-to-translate-kitchen-suite)。
- **发现了问题？** 在任意程序右上角按 **bug** 按钮：它会在这里打开一个已填好的 issue。想自己修复？勾选*我想自己修复*，
  然后按照 [CONTRIBUTING.md](../../CONTRIBUTING.md) 操作（认领它，发送 pull request；修复会在下一轮 beta → rc → stable 中发布）。
- **从源码构建**：[Node.js 22](https://nodejs.org) 和 [Python 3.12](https://www.python.org)，然后

  ```bash
  npm install
  npm run start:pan        # or start:whisk, start:spatula, start:diffuser, start:colander, start:ladle, start:manager
  npm test                 # suite-core and Manager tests + code checks for every program
  npm run package -- pan   # build installers for this computer's OS
  ```

- 指南（英文）：[所有手册](../../docs/manuals/README.md) · [MAINTAINER_GUIDE.md](../MAINTAINER_GUIDE.md) ·
  [docs/KITCHEN_SUITE_GUIDE.md](../../docs/KITCHEN_SUITE_GUIDE.md) · [docs/PORTING.md](../../docs/PORTING.md) · [docs/FILE_TYPES.md](../../docs/FILE_TYPES.md) ·
  [docs/UPDATE_CONTRACT.md](../../docs/UPDATE_CONTRACT.md) · [docs/LOCALIZATION.md](../../docs/LOCALIZATION.md) · [行为准则](../../.github/CODE_OF_CONDUCT.md)

## Kitchen Suite 是如何制作的

Kitchen Suite 由人设计，为人而做。每个程序做什么、应该给人什么感觉，都是亲手构思的，标志也是在 Illustrator 中亲手绘制的。
Spatula 的角色同样是手工制作的：Spat 2D 和 Faber 用 Illustrator 和 Procreate 绘制，3D 的 Spat 在 Blender 中建模和绘制纹理。

代码是在 AI 编程助手（Claude）的帮助下编写的，我们宁愿主动说明，也不想让你自己发现。它被用来打造工具，而不是创作艺术：
目标是让艺术家，尤其是初学者，能用自己的双手制作游戏，而不需要 AI 来填补空白。

- **Kitchen Suite 中没有任何东西会替你创作。** 模型、纹理、骨架、动画、声音和特效都由你亲手制作，使用的是编辑工具和
  每项设置都由你掌控的程序化生成器。例如，Pan 的语音是一个共振峰合成器，而不是训练出来的模型。
- **除非你要求，否则不会安装任何 AI 模型或语言模型。** 程序唯一可能下载的模型是 Spatula 的动作捕捉追踪器，它在你的视频中
  跟踪身体（不创造任何东西）。只有在你按下*安装*时才会安装，并且在你的电脑上运行。
- **AI 附加功能是可选的，在你开启之前一直关闭**：Pan 的 ElevenLabs 附加组件（语音和音效，使用你自己的 ElevenLabs 账户和密钥）、
  Colander 对测试运行的 AI 评析（使用你自己的密钥或 Claude），以及机器人按钮背后的 Claude Code 连接（让你自己安装的
  Claude Code 使用该程序；它留在你的电脑上，不会安装任何东西）。你完全可以从不碰它们而完整使用每个程序。
- **永远自由开放。** GPL 许可证保证没有人能把 Kitchen Suite 变成闭源。我们希望它越来越多地由真实的人塑造：艺术家、开发者、
  译者、测试者。请参阅[参与贡献](#参与贡献)。

## 许可证

Kitchen Suite 是**自由软件**：你可以依据 [GNU 通用公共许可证 v3.0 或更高版本](../../LICENSE) 使用、研究、分享和修改它。
得益于[插件例外](../PLUGIN-EXCEPTION.md)，插件可以使用任何许可证。名称和标志（Kitchen Suite、Whisk、Pan、Spatula、Diffuser、Colander、Ladle、K）
用于标识官方发布版：修改后的版本需要使用自己的名称和图标，参见 [TRADEMARKS.md](../TRADEMARKS.md)。
第三方部分保留其各自的许可证：[docs/LICENSING.md](../../docs/LICENSING.md)。

<p align="center"><sub>由 Kitchen Suite 贡献者制作。</sub></p>
