# 韓国語注釈：漢字語と外来語

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · [English](README.en.md) · **日本語** · [한국어](README.ko.md)

韓国語の文章に、**漢字語の漢字**（경제 → 經濟）や外来語の原語（커피 → coffee）を表示する Chrome / Edge の拡張機能です。韓国語学習や、ハングルと漢字の混用文（국한문혼용）を読むときに使えます。ウェブ、EPUB、SRT はそれぞれ独立してインストールできます。

## 拡張機能を選ぶ

| 拡張機能 | 用途 | ZIP を直接ダウンロード | ガイド |
| --- | --- | --- | --- |
| ウェブ版 | 韓国語のウェブページで漢字や外来語の原語を本文に表示します。 | [Web v2.1.1 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip) | [詳しい使い方](apps/web/README.md) |
| EPUB 版 | 韓国語の電子書籍全体に注釈を付け、章構成を保った EPUB を書き出します。 | [EPUB v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/epub-v2.0.7/Korean-EPUB-Annotator-v2.0.7.zip) | [詳しい使い方](apps/epub/README.md) |
| SRT 字幕版 | 韓国語・二言語字幕に注釈を付け、タイムコードと他言語の行を残します。 | [SRT v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/srt-v2.0.7/Korean-SRT-Annotator-v2.0.7.zip) | [詳しい使い方](apps/srt/README.md) |

## ウェブ版の選び方

- [Web v2.1.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable) — 通常の閲覧向けの安定版にはローカル WSD モデルは含まれません。
- [Web v2.2.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.2.1) — プレリリース版には、読みが同じ漢字語の語義を文脈から判別する WSD モデルが含まれます。

**どちらの版でも大規模言語モデル（LLM）による確認を選べます。** 辞書を取り込めば、基本的な注釈はブラウザー内で完結します。文脈から語義を判断したいときは、API で自動確認するか、拡張機能が生成したプロンプトをチャットに貼り付け、回答を拡張機能に戻してください。どちらの方法にも内蔵 WSD モデルは不要です。

> **初回のページ全体の注釈**
>
> 初めて「ページ全体を注釈」を押すと、形態素解析エンジンや辞書の読み込みに時間がかかることがあります。連打せず、ページを開いたままお待ちください。通常、次のページからは速くなります。ブラウザーの再起動後は再度読み込む場合があります。

### モデルの出典

[Hanja-WSD Base (run6)](https://huggingface.co/LinkinShan/hanja-wsd-base) · [Evsio0n/hanja-wsd](https://github.com/Evsio0n/hanja-wsd) · [変換の詳細](tools/hanja-wsd/NOTICE.md)

原モデルと手法の開発者は Qifeng Xu 氏です。本プロジェクトではブラウザー用に INT8 の重みと ONNX グラフに変換しました。

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — 非営利利用に限ります。再配布にはクレジット表示と同一ライセンスの継承が必要です。

## ポップアップ辞書との違い

一語ずつ辞書を開く代わりに、文章そのものに注釈が付きます。ハングルを一律に漢字へ変換するのではなく、辞書と文脈を使って語を判別します。端末内の処理には API が不要で、必要に応じてモデルによる確認を使えます。

## インストールと更新

1. 上の表から必要な ZIP を直接ダウンロードして展開します。
2. Chrome または Edge の拡張機能管理画面でデベロッパー モードを有効にし、展開した拡張機能を読み込む項目から `manifest.json` のあるフォルダーを選びます。
3. 更新するときは、バックアップを取ったうえで既存の拡張機能フォルダー内のファイルを置き換え、拡張機能を再読み込みします。別のフォルダーから読み込むと、拡張機能 ID が変わり、既存の設定や辞書を参照できない場合があります。

## 辞書

作成済み辞書は ZIP を展開して DB を読み込みます。国立国語院の公式 JSON 辞書は ZIP のまま読み込めます。

- [作成済み辞書 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/hanja_dict.zip)
- [公式辞書ダウンロード](https://krdict.korean.go.kr/download/downloadPopup)

## モデルによる確認（任意）

辞書を読み込めば、基本の注釈は端末内で動き、API は不要です。曖昧な語は API や手動チャットで確認できます。共有してよい文章だけを選んだサービスに送ってください。

## 構成

3 つの拡張機能は同じリポジトリで管理し、それぞれ独立してインストール・リリースできます。共通パッケージ：[`packages/core`](packages/core) · [`packages/dictionary`](packages/dictionary) · [`packages/llm`](packages/llm)。

[ビルド・テスト・リリース](docs/build-and-release.md)

## 謝辞

Kiwi、Pyodide、fflate の各プロジェクトと、『韓国語基礎辞典』を編纂した韓国の国立国語院に感謝します。配布用辞書のテキストデータには [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/) が適用されます。

[Arrow36 / Hangul-Hanja-mixed-script](https://github.com/Arrow36/Hangul-Hanja-mixed-script) に感謝します。本プロジェクトは、同プロジェクトの韓国語の漢字変換・辞書処理コードの一部を利用し、改変しています。再利用したコードには GPL-3.0 が適用されます。

[第三者の告知](packages/shared/THIRD_PARTY_NOTICES.md) · [Arrow36 のライセンス](packages/shared/third_party/Arrow36-LICENSE.txt)

## ライセンス

本プロジェクト独自のソースコードは [GNU GPL バージョン 3 のみ](LICENSE)で提供されます。第三者のコンポーネントと辞書データには、それぞれのライセンスが適用されます。
