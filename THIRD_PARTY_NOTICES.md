# Third Party Notices

本リポジトリは、以下のサードパーティのソフトウェア・コンテンツに依存しています。それぞれの公式利用規約・ガイドラインに従ってご利用ください。

> **注**: 本リポジトリは [zundamon-code-notify](https://github.com/kurpsaki/zundamon-code-notify) からの fork です。VOICEVOX キャラクターを「ずんだもん」から「冥鳴ひまり」に差し替えていますが、ソースコードの構造と環境変数名 (`ZUNDAMON_*`) は上流からの移行容易性を保つためそのまま維持しています。

---

## 1. VOICEVOX

本リポジトリで使用する音声は、いずれも **VOICEVOX** によって合成されたものです。使い方は下記の 3 通りがあります。

1. **同梱 WAV (事前生成)**: `assets/` 以下の `done.wav` / `attention.wav` / `subagent_done.wav` は、VOICEVOX で事前に合成した WAV ファイルです。
2. **事前生成スクリプト**: `scripts/generate-voices.sh` はローカルで起動している VOICEVOX エンジンに HTTP リクエストを投げて、上記 WAV を生成・上書きします。
3. **リアルタイム合成**: `ZUNDAMON_USE_VOICEVOX=1` を指定すると、hook 呼び出しごとにローカル VOICEVOX エンジンへ `audio_query` → `synthesis` を投げて一時 WAV を生成・再生します。一時ファイルは再生後に削除されます。

**どの方法で利用する場合でも、生成・再生される音声は VOICEVOX 利用規約の対象になります。**

- プロダクト名: **VOICEVOX**
- 公式サイト: https://voicevox.hiroshiba.jp/
- 利用規約: https://voicevox.hiroshiba.jp/term/

### 遵守事項

- 本リポジトリは **VOICEVOX ソフトウェア本体を同梱していません**。VOICEVOX 本体を利用する場合は、公式サイトからダウンロードし、公式の利用規約に同意のうえで使用してください。
- VOICEVOX を使って合成した音声の利用、再配布、改変、商用利用は、**VOICEVOX 利用規約** の定めるところに従います。同梱 WAV、事前生成、リアルタイム合成のいずれも同じ規約の対象です。
- リアルタイム合成モードで読み上げさせるフレーズ (`phrases.json` や環境変数で差し替えたもの) も VOICEVOX 利用規約の対象です。禁止用途に該当するテキストを読み上げさせないでください。
- 本リポジトリを fork / 再配布する場合、その派生物にも同じ規約が引き続き適用されます。派生物の利用者に対してもこの注意書きを引き継いでください。

---

## 2. VOICEVOX:冥鳴ひまり (音源クレジット)

本リポジトリで使用する音声合成キャラクターは **冥鳴ひまり (めいめいひまり)** です。

- キャラクター名: **冥鳴ひまり**
- 公式サイト: https://www.meimeihimari.com/
- 利用規約: https://www.meimeihimari.com/terms-of-use
- VOICEVOX 上の speaker ID: `14` (ノーマル / 1 スタイルのみ)

### 必須クレジット表記

VOICEVOX で合成した冥鳴ひまりボイスを配布・公開する場合は、次のクレジット表記が必要です (本リポジトリの README にも記載済み):

```
VOICEVOX:冥鳴ひまり
```

### 遵守事項

- 本リポジトリを fork / 再配布する場合も、**VOICEVOX:冥鳴ひまり** のクレジット表記を省略しないでください。
- 冥鳴ひまりの音源・キャラクター利用にあたっては、**冥鳴ひまり公式利用規約** を必ず確認してください。事前申請は不要ですが、クレジット表記は必須で、不適切な用途は禁止されています。
- 規約は更新される可能性があります。公開・再配布の前には **必ず最新版** を確認してください。

---

## 3. 禁止用途 (必読)

VOICEVOX 利用規約および冥鳴ひまり利用規約は、以下のような用途での使用を禁止しています (概要)。**下記はあくまで要約であり、公式規約の原文が最新かつ正式です。** 詳細は必ず公式サイトで確認してください。

- 公序良俗に反する用途
- 特定の政治的・宗教的主張に紐づける用途
- 情報商材、マルチ商法、その他射幸心を煽る商材等への利用
- 虚偽情報・フェイクニュースの拡散、詐欺、なりすまし等
- 反社会的勢力・犯罪行為との関与
- キャラクターの人格・イメージを著しく毀損する用途
- 他者の権利 (著作権・肖像権・プライバシー権等) を侵害する用途
- 性的・暴力的・差別的な表現での利用

**上記のいずれか、もしくは公式規約で禁止されている用途では、本リポジトリを絶対に使用しないでください。**

---

## 4. 公式規約 URL (再掲)

公開・再配布・改変の前に、必ず最新版を確認してください。

- VOICEVOX 利用規約: **https://voicevox.hiroshiba.jp/term/**
- 冥鳴ひまり利用規約: **https://www.meimeihimari.com/terms-of-use**

---

## 5. 免責

本リポジトリの著作者は、VOICEVOX / 冥鳴ひまりの権利者ではありません。本リポジトリの利用に関連して生じたいかなる損害・規約違反についても、利用者自身の責任のもとで使用していただくものとし、著作者は一切の責任を負いません。

本リポジトリのコード部分のライセンスは [MIT License](./LICENSE) ですが、**音声データはこれとは別の規約** (VOICEVOX 利用規約 / 冥鳴ひまり利用規約) が適用されます。コードの MIT ライセンスが、音声データの利用を無条件で許諾するものではない点にご注意ください。

なお、本リポジトリは [zundamon-code-notify](https://github.com/kurpsaki/zundamon-code-notify) からの fork であり、上流の MIT ライセンス上の著作権表記も [LICENSE](./LICENSE) 内に保持しています。

---

## 6. 紹介動画とバナー

`assets/himari-code-notify-intro.mp4`、`assets/himari-code-notify-intro-poster.jpg`、`assets/banner.webp` では、以下の素材とツールを使用しています。

### 声（VOICEVOX:冥鳴ひまり）

動画で流れる声は、同梱の `assets/attention.wav` と `assets/done.wav` です。動画の再利用にも、上記「1. VOICEVOX」と「2. VOICEVOX:冥鳴ひまり」の規約が適用されます。

クレジット表記: `VOICEVOX:冥鳴ひまり`  
利用規約: https://www.meimeihimari.com/terms-of-use

### 街並み（国土交通省 PLATEAU）

国土交通省 PLATEAU「3D都市モデル」（東京都中央区・江東区、2025年度）（https://www.mlit.go.jp/plateau/ ）を加工して作成しました。

- 利用条件: [PLATEAU サイトポリシー](https://www.mlit.go.jp/plateau/site-policy/)
- 夜の色や窓明かりは加工で加えたものです。橋、山、空、車は独自に作成しました。実際の景観とは異なり、国土交通省が作成したものではありません。

### キャラクターの絵

動画とバナーの冥鳴ひまりのイラストは、画像生成 AI で作成したものです。冥鳴ひまり公式の立ち絵素材ではありません。

### 家具・小物・質感（Poly Haven）

[Poly Haven](https://polyhaven.com/) の 3D モデルとテクスチャを [CC0](https://polyhaven.com/license) のもとで使用しています。クレジット表記は不要な素材ですが、出どころとして書いておきます。

### 効果音と音楽

効果音と音楽は、手元の PC で動かした生成 AI で作成しました。

| 用途 | 使用したモデル |
|------|----------------|
| 効果音 | [MOSS-SoundEffect v2.0](https://huggingface.co/OpenMOSS-Team/MOSS-SoundEffect-v2.0)（Apache-2.0） |
| 音楽 | ACE Music V1 Flash |

### 制作に使用した主なツール

以下は制作時に使用したもので、本リポジトリには同梱していません。

- 映像: Blender、OpenCV、Real-ESRGAN、HyperFrames、FFmpeg
- 音: pedalboard、Dragonfly Reverb
- ガラスの曇りと波紋の表現は [glsl-studies](https://github.com/gokayfem/glsl-studies)（MIT）を参考にしました。
