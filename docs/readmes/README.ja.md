<div align="center">

<p align="center"><sub><a href="../../README.md">English</a> · <a href="../../docs/readmes/README.it.md">Italiano</a> · <a href="../../docs/readmes/README.es.md">Español</a> · <a href="../../docs/readmes/README.de.md">Deutsch</a> · <a href="../../docs/readmes/README.fr.md">Français</a> · <a href="../../docs/readmes/README.pt-BR.md">Português (Brasil)</a> · <a href="../../docs/readmes/README.zh-CN.md">简体中文</a> · <b>日本語</b> · <a href="../../docs/readmes/README.ko.md">한국어</a> · <a href="../../docs/readmes/README.ar.md">العربية</a> · <a href="../../docs/readmes/README.tr.md">Türkçe</a></sub></p>

<img src="../../packages/suite-core/branding/kitchen-suite-manager/icon-256.png" width="112" alt="Kitchen Suite">

# Kitchen Suite

**ゲーム制作のための、自由でオープンなツール。**<br>
3D キット、サウンド、アニメーション、エフェクト、インターフェース、テスト：連携して動く 6 つの専用プログラム。Windows、macOS、Linux 対応。

[![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0--or--later-5665bf?style=flat-square)](../../LICENSE)
[![Latest release](https://img.shields.io/github/v/release/notomm/kitchen-suite?include_prereleases&sort=semver&style=flat-square&label=release&color=5665bf)](https://github.com/notomm/kitchen-suite/releases)
![Platforms](https://img.shields.io/badge/platforms-Windows%20·%20macOS%20·%20Linux-555?style=flat-square)

<a href="../../docs/DOWNLOAD.md"><img src="https://img.shields.io/badge/Download-Kitchen%20Suite%20Manager-5665bf?style=for-the-badge" alt="Kitchen Suite Manager をダウンロード"></a>
&nbsp;
<a href="../../docs/DOWNLOAD.md#all-programs"><img src="https://img.shields.io/badge/Or%20pick%20one-program-333?style=for-the-badge" alt="すべてのリリース"></a>
&nbsp;
<a href="#official-plug-ins"><img src="https://img.shields.io/badge/%E3%83%97%E3%83%A9%E3%82%B0%E3%82%A4%E3%83%B3-6-333?style=for-the-badge" alt="公式プラグイン"></a>

</div>

<br>

> [!NOTE]
> このページは AI による初期翻訳で、まだネイティブスピーカーの確認を受けていません。正式な内容は[英語の README](../../README.md) です。
> 間違いを見つけたら、[修正にご協力ください](../../CONTRIBUTING.md#how-to-translate-kitchen-suite)。

> [!IMPORTANT]
> **Kitchen Suite はオープンベータです。** すべて動作しますが、まだ若いソフトです。これまでプログラムは 1 台の Windows PC でしか
> 使われ、テストされていません。macOS 版と Linux 版は変更のたびに自動でビルド・チェックされていますが、実際にはほとんど使われて
> いません。荒削りな部分もあるはずなので、壊れたところ、わかりにくいところ、足りないものを教えてください。どのプログラムでも
> **bug** ボタンを押すか、[issue を作成](https://github.com/notomm/kitchen-suite/issues)してください。報告のひとつひとつが、そして
> 試してくれる一人ひとりが、ツールを良くしていきます。

## プログラム

<table>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/whisk.png" width="44" height="42" alt=""></sub> Whisk
Godot、Unreal、Blender 向けのローポリ・ピクセルアート 3D **モジュラーキット**。レベルキット全体をモデリング、ペイント、シェーディングして書き出せます。<br>
<sub><code>.wsk</code> · <a href="../VIDEOS.md#whisk">▶ 動画</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Whisk">マニュアル</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/pan.png" width="44" height="42" alt=""></sub> Pan
ゲームの**サウンド**：効果音、ボイス、クリーチャーの鳴き声、MIDI 音楽、録音、本格的なミキサー。オフラインで動作します。<br>
<sub><code>.pan</code> · <a href="../VIDEOS.md#pan">▶ 動画</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Pan">マニュアル</a> · <a href="#official-plug-ins">プラグイン</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../../docs/images/readme/whisk.webp" alt="Whisk"></td>
<td width="50%" valign="top"><img src="../../docs/images/readme/pan.webp" alt="Pan"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/spatula.png" width="44" height="42" alt=""></sub> Spatula
2D と 3D の**リギングとアニメーション**、自動リグ、リターゲット、スプライトシート、動画からのモーションキャプチャ。<br>
<sub><code>.spat</code> · <a href="../VIDEOS.md#spatula">▶ 動画</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Spatula">マニュアル</a> · <a href="#official-plug-ins">プラグイン</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/diffuser.png" width="44" height="42" alt=""></sub> Diffuser
リアルタイム **VFX**：パーティクル、液体、ガス、シェーダー、パストレーシング、Godot と Unreal 向けのレンダー。<br>
<sub><code>.dfsr</code> · <a href="../VIDEOS.md#diffuser">▶ 動画</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Diffuser">マニュアル</a> · <a href="#official-plug-ins">プラグイン</a></sub>
</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="../../docs/images/readme/spatula.webp" alt="Spatula"></td>
<td width="50%" valign="top"><img src="../../docs/images/readme/diffuser.webp" alt="Diffuser"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/colander.png" width="44" height="42" alt=""></sub> Colander
ビルド済みのゲームやアプリを AI なしで**モンキーテスト**：ランダム入力、クラッシュとフリーズのレポート、動画。<br>
<sub><a href="../VIDEOS.md#colander">▶ 動画</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Colander">マニュアル</a></sub>
</td>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/ladle.png" width="44" height="42" alt=""></sub> Ladle
ゲームの中でそのまま動く**インターフェース、HUD、モーションデザイン**：描いて、動かして、シェーダーや動作するボタンを加え、Godot、Unreal、動画に書き出せます。<br>
<sub><code>.ladl</code> · <a href="../VIDEOS.md#ladle">▶ 動画</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Ladle">マニュアル</a> · <a href="#official-plug-ins">プラグイン</a></sub>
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
ハブ：すべてのプログラムを**インストール、アップデート、起動**し、リリースチャンネルを切り替え、プラグインを管理し、テーマを統一します。<br>
<sub>任意 · <a href="../VIDEOS.md#kitchen-suite-manager">▶ 動画</a> · <a href="https://github.com/notomm/kitchen-suite/wiki/Kitchen-Suite-Manager">マニュアル</a></sub>
</td>
<td width="50%" valign="top"><img src="../../docs/images/readme/manager.webp" alt="Kitchen Suite Manager"></td>
</tr>
<tr>
<td width="50%" valign="top">

### <sub><img src="../../docs/images/readme/icons/recipe.png" width="44" height="42" alt=""></sub> Recipe
テキストでもノードでも書けるゲーム用**スクリプト言語**。片方を変えると、もう片方も変わります。1 つのスクリプトから GDScript、C#、Unreal C++ を生成でき、VS Code、Godot、Unreal で使えます。専用のリポジトリがあります。<br>
<sub>早期プレビュー · <code>.recp</code> · <a href="../VIDEOS.md#recipe">▶ 動画</a> · <a href="https://github.com/notomm/recipe/wiki">マニュアル</a> · <a href="https://github.com/notomm/recipe">GitHub</a></sub>
</td>
<td width="50%" valign="top"><img src="../../docs/images/readme/recipe.webp" alt="Recipe"></td>
</tr>
</table>

<br>

<a id="official-plug-ins"></a>

## 公式プラグイン

同じチームによる無料の拡張です。プログラムの *環境設定 ▸ プラグイン ▸ 公式プラグイン*、または Kitchen Suite Manager からインストールできます。

<table>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/character-creator"><img src="https://raw.githubusercontent.com/notomm/character-creator/main/docs/img/preview.webp" alt="Character Creator"></a>

<sub><img src="../images/readme/icons/spatula.png" width="22" height="21" alt=""></sub> [**Character Creator**](https://github.com/notomm/character-creator) <sub>対象： Spatula</sub><br>
アニメ調からピクセルスプライトまで、6 つのスタイルのキャラクターをリグ付きで作成。
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/spatula-montage"><img src="https://raw.githubusercontent.com/notomm/spatula-montage/main/docs/img/preview.webp" alt="Montage"></a>

<sub><img src="../images/readme/icons/spatula.png" width="22" height="21" alt=""></sub> [**Montage**](https://github.com/notomm/spatula-montage) <sub>対象： Spatula</sub><br>
リグ付きキャラクターと並べて、動画、タイトル、音声を編集。
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/diffuser-vjing"><img src="https://raw.githubusercontent.com/notomm/diffuser-vjing/main/docs/img/preview.webp" alt="VJing"></a>

<sub><img src="../images/readme/icons/diffuser.png" width="22" height="21" alt=""></sub> [**VJing**](https://github.com/notomm/diffuser-vjing) <sub>対象： Diffuser</sub><br>
クリップ、ノード、プロジェクションマッピングで、ビートに合わせたライブ映像。
</td>
</tr>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-studio"><img src="https://raw.githubusercontent.com/notomm/pan-studio/main/docs/img/amp.jpg" alt="Pan Studio"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**Pan Studio**](https://github.com/notomm/pan-studio) <sub>対象： Pan</sub><br>
12 のエフェクト、6 つのギターアンプ、14 の録音楽器パック（任意）。
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-score"><img src="https://raw.githubusercontent.com/notomm/pan-score/main/docs/img/tab.jpg" alt="Score"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**Score**](https://github.com/notomm/pan-score) <sub>対象： Pan</sub><br>
ギターとベースの TAB 譜、ピアノ譜、Guitar Pro ファイル、PDF、録音から音符への変換。
</td>
<td width="33%" valign="top">

<a href="https://github.com/notomm/pan-live"><img src="https://raw.githubusercontent.com/notomm/pan-live/main/docs/img/dj.jpg" alt="DJ / Live"></a>

<sub><img src="../images/readme/icons/pan.png" width="22" height="21" alt=""></sub> [**DJ / Live**](https://github.com/notomm/pan-live) <sub>対象： Pan</sub><br>
ライブ用のクリップとシーン、2 台の DJ デッキ、手早いサンプラー。
</td>
</tr>
<tr>
<td width="33%" valign="top">

<a href="https://github.com/notomm/ladle-print"><img src="https://raw.githubusercontent.com/notomm/ladle-print/main/docs/img/preview.webp" alt="Print"></a>
</td>
<td colspan="2" valign="middle">

<sub><img src="../images/readme/icons/ladle.png" width="22" height="21" alt=""></sub> [**Print**](https://github.com/notomm/ladle-print) <sub>Ladle 用</sub><br>
本と雑誌：12 種類のレイアウト、自分の文章と画像、InDesign ファイル（<code>.idml</code>）、印刷所向けの PDF。
</td>
</tr>
</table>

## クロスプラットフォーム

すべてのプログラムは **Windows 10/11（x64）**、**macOS（Apple Silicon）**、**Linux（x64）** で動作し、GitHub Actions で同じコードから
ビルドされます。各リリースにはプログラムごとに、Windows のインストーラー（ユーザー単位、管理者権限不要）とポータブル .zip、
macOS の .dmg と .zip、Linux の AppImage、.deb、.tar.gz が含まれます。

プロジェクトファイルはダブルクリックで開き、エクスプローラー、Finder、Linux のファイルマネージャーで専用のアイコンが表示されます。

<p align="center">
<img src="../../packages/suite-core/branding/file-icons/wsk-128.png" width="64" alt=".wsk">
<img src="../../packages/suite-core/branding/file-icons/pan-128.png" width="64" alt=".pan">
<img src="../../packages/suite-core/branding/file-icons/spat-128.png" width="64" alt=".spat">
<img src="../../packages/suite-core/branding/file-icons/dfsr-128.png" width="64" alt=".dfsr">
<img src="../../packages/suite-core/branding/file-icons/ladl-128.png" width="64" alt=".ladl">
<img src="../../packages/suite-core/branding/file-icons/uitheme-128.png" width="64" alt=".uitheme">
</p>

## Kitchen Suite Manager

クリエイティブクラウドのアプリのようですが、無料でオフラインにも強い作りです。**使うかどうかは自由です**。どのプログラムも
単体でダウンロード、インストール、アップデートできます。

<table>
<tr>
<td width="50%"><img src="../../docs/images/readme/manager-themes.jpg" alt="テーマ"></td>
<td width="50%"><img src="../../docs/images/readme/manager-recent.jpg" alt="最近のプロジェクト"></td>
</tr>
</table>

- **アプリ**：各プログラムのインストール、アップデート（または*すべてアップデート*）、起動、検証、修復、アンインストール。インストール先は自由に選べ、使用容量も表示します。
- **リリースチャンネル**：安定版、リリース候補、ベータを、スイート全体またはプログラムごとに。
- **プラグイン**：すべてのプログラムのプラグインを 1 か所に。公式リスト付き。
- **テーマ**：各プログラムと同じ*テーマのカスタマイズ*パネル、各プログラムのダーク / ライトテーマ、*Default Dark* / *Default Light*
  （各プログラム固有のもの）、そして**テーマをスイートに適用**。各プログラムで個別のテーマも選べます。
- 全プログラムの**最近のプロジェクト**を、プロジェクト内に保存されたプレビュー付きで。全設定の**バックアップ / 復元**。
- **言語**：スイート全体の言語（English、Italiano、Español、Deutsch、Français、Português (Brasil)、简体中文、日本語、한국어、العربية、Türkçe）、
  またはプログラムごとの言語を選べます。言語パックは一度ダウンロードすれば全プログラムで共有されます。
- お好みでコンピューターと同時に起動し、トレイで待機し、バックグラウンドでアップデートを確認し、オフラインでも動作します。

## Godot スタイルのオープンソースリリース

開発は `main` 上でオープンに行われます。リリースは [Godot](https://godotengine.org) と同じ、シンプルなサイクルで進みます。

| 段階 | タグ | GitHub 上 | 対象 |
|---|---|---|---|
| **dev** | （`main` への各コミット） | CI ビルド | コントリビューター |
| **beta** | `v1.1.0-beta.1`、`-beta.2`… | Pre-release | テスター |
| **rc** | `v1.1.0-rc.1` | Pre-release | リリース前に手伝いたい人すべて |
| **stable** | `v1.1.0` | **Latest release** | すべての人 |

スイート全体で**1 つのバージョン**を共有します（現在は `1.0.0-beta.1`、[`version.json`](../../tools/release/version.json) に記載）。各プログラムは起動時に
チャンネル上の新しいバージョンを確認し、*「バージョン X へのアップデートがあります。今すぐインストールしますか？」*
（今すぐインストール · あとで · このバージョンをスキップ）と尋ねます。オフラインでは何も起きず、何も待ちません。

## アドオンと公式プラグイン

| | **アドオン** | **プラグイン** |
|---|---|---|
| 内容 | ダウンロードしたプログラムに**内蔵**の機能 | 誰でも**別に作れる**拡張機能 |
| 使い方 | *環境設定 ▸ アドオン*でオン | *環境設定 ▸ プラグイン*で `.zip`、フォルダー、`.js` をインストール、または**公式リスト**から選択 |
| 例 | Spatula の Faber と MakeHuman のメッシュ、Diffuser の PBR Maker、Pan の ElevenLabs | 自作のツール、エフェクト、エクスポーター |

公式プラグインはそれぞれのリポジトリにあり、[`plugins-registry.json`](../../plugins-registry.json) に載っています。どのプログラムからも
Manager からもインストールできます。作り方と公開方法：[docs/PLUGINS.md](../../docs/PLUGINS.md)。

## コントリビュート

Kitchen Suite はオープンに作られていて、どんな手助けも歓迎です：バグ報告、修正、翻訳、プラグイン。

- **ほかの言語を話せますか？** 英語以外の言語はすべて AI で作った初稿で、ネイティブスピーカーを待っています。いくつかの言葉を
  直すだけでも立派な最初の貢献です。[Kitchen Suite の翻訳方法](../../CONTRIBUTING.md#how-to-translate-kitchen-suite)をご覧ください。
- **バグを見つけましたか？** どのプログラムでも右上の **bug** ボタンを押すと、ここに報告が用意されます。自分で直したいなら
  *自分で直したい*にチェックを入れ、[CONTRIBUTING.md](../../CONTRIBUTING.md) に従ってください（担当を宣言し、プルリクエストを送る。
  修正は次の beta → rc → stable のサイクルで出ます）。
- **ソースからビルド**：[Node.js 22](https://nodejs.org) と [Python 3.12](https://www.python.org) を用意して

  ```bash
  npm install
  npm run start:pan        # or start:whisk, start:spatula, start:diffuser, start:colander, start:ladle, start:manager
  npm test                 # suite-core and Manager tests + code checks for every program
  npm run package -- pan   # build installers for this computer's OS
  ```

- ガイド（英語）：[すべてのマニュアル](../../docs/manuals/README.md) · [MAINTAINER_GUIDE.md](../MAINTAINER_GUIDE.md) ·
  [docs/KITCHEN_SUITE_GUIDE.md](../../docs/KITCHEN_SUITE_GUIDE.md) · [docs/PORTING.md](../../docs/PORTING.md) · [docs/FILE_TYPES.md](../../docs/FILE_TYPES.md) ·
  [docs/UPDATE_CONTRACT.md](../../docs/UPDATE_CONTRACT.md) · [docs/LOCALIZATION.md](../../docs/LOCALIZATION.md) · [行動規範](../../.github/CODE_OF_CONDUCT.md)

## Kitchen Suite の作り方

Kitchen Suite は人が、人のためにデザインしています。各プログラムが何をし、どんな使い心地であるべきかは人の手で考え、ロゴも
Illustrator で手描きしました。Spatula のキャラクターも手作りです。Spat 2D と Faber は Illustrator と Procreate で描き、3D の Spat は
Blender でモデリングとテクスチャリングをしました。

コードは AI コーディングアシスタント（Claude）の助けを借りて書きました。あとから知られるより、自分たちで言っておきたいと
思います。AI はツールを作るために使ったのであって、アートを作るためではありません。目標は、アーティスト、とりわけ初心者が、
すき間を AI に埋めてもらうことなく、自分の手でゲームを作れるようにすることです。

- **Kitchen Suite があなたの代わりにアートを作ることはありません。** モデル、テクスチャ、リグ、アニメーション、サウンド、
  エフェクトはあなたが作ります。使うのは編集ツールと、すべての設定をあなたが操作するプロシージャルジェネレーターです。
  たとえば Pan のボイスはフォルマント合成器で、学習済みモデルではありません。
- **頼まない限り、AI モデルや言語モデルがインストールされることはありません。** プログラムがダウンロードしうる唯一のモデルは
  Spatula のモーションキャプチャ用トラッカーで、動画の中の体を追いかけるだけです（何も生成しません）。*インストール*を押した
  ときだけインストールされ、あなたのコンピューターで動きます。
- **AI の追加機能は任意で、オンにするまでオフです**：Pan の ElevenLabs アドオン（ボイスと効果音。あなた自身の ElevenLabs
  アカウントとキーを使用）、Colander のテスト実行に対する AI 講評（あなた自身のキーまたは Claude を使用）、ロボットボタンの
  背後にある Claude Code 接続（あなたが自分でインストールした Claude Code がプログラムを操作できるようにします。あなたの
  コンピューター内で完結し、何もインストールしません）。これらに一切触れなくても、すべてのプログラムを完全に使えます。
- **ずっと自由でオープン。** GPL ライセンスにより、誰も Kitchen Suite をクローズドにはできません。アーティスト、開発者、
  翻訳者、テスターなど、実在の人たちの手でもっともっと形作られていってほしいと思っています。[コントリビュート](#コントリビュート)をご覧ください。

## ライセンス

Kitchen Suite は**自由ソフトウェア**です。[GNU General Public License v3.0 以降](../../LICENSE)のもとで、使用、研究、共有、改変ができます。
[プラグイン例外](../PLUGIN-EXCEPTION.md)により、プラグインはどんなライセンスでも使えます。名前とロゴ（Kitchen Suite、Whisk、Pan、Spatula、
Diffuser、Colander、Ladle、K）は公式リリースを示すもので、改変版には独自の名前とアイコンが必要です。[TRADEMARKS.md](../TRADEMARKS.md) を参照してください。
サードパーティの部分はそれぞれのライセンスに従います：[docs/LICENSING.md](../../docs/LICENSING.md)。

<p align="center"><sub>Kitchen Suite のコントリビューターが作りました。</sub></p>
