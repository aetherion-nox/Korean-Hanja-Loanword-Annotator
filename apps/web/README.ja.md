# 韓国語ウェブ注釈ツール

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · [English](README.en.md) · **日本語** · [한국어](README.ko.md)

[Web v2.1.1 ZIP をダウンロード](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip) · [v2.1.1 Release](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable)

韓国語のウェブページに漢字や外来語の原語を表示します。ページ全体や選択範囲の注釈はブラウザー内で実行でき、必要に応じて AI による語義の確認も利用できます。基本機能に API キーやローカルサーバーは不要です。

## ウェブ版の選び方

- [Web v2.1.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable) — 通常の閲覧向けの安定版にはローカル WSD モデルは含まれません。
- [Web v2.2.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.2.1) — プレリリース版には、読みが同じ漢字語の語義を文脈から判別する WSD モデルが含まれます。

**どちらの版でも大規模言語モデル（LLM）による確認を選べます。** 辞書を取り込めば、基本的な注釈はブラウザー内で完結します。文脈から語義を判断したいときは、API で自動確認するか、拡張機能が生成したプロンプトをチャットに貼り付け、回答を拡張機能に戻してください。どちらの方法にも内蔵 WSD モデルは不要です。

> **初回のページ全体の注釈**
>
> 初めて「ページ全体を注釈」を押すと、形態素解析エンジンや辞書の読み込みに時間がかかることがあります。連打せず、ページを開いたままお待ちください。通常、次のページからは速くなります。ブラウザーの再起動後は再度読み込む場合があります。

### モデルの出典

[Hanja-WSD Base (run6)](https://huggingface.co/LinkinShan/hanja-wsd-base) · [Evsio0n/hanja-wsd](https://github.com/Evsio0n/hanja-wsd) · [変換の詳細](../../tools/hanja-wsd/NOTICE.md)

原モデルと手法の開発者は Qifeng Xu 氏です。本プロジェクトではブラウザー用に INT8 の重みと ONNX グラフに変換しました。

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — 非営利利用に限ります。再配布にはクレジット表示と同一ライセンスの継承が必要です。

## 1. 拡張機能をインストール

1. [GitHub Releases](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip) から、添付ファイルの **`Korean-Web-Annotator-v*.zip`**（完全版）をダウンロードします。GitHub が自動生成する **Source code** ZIP は使用しないでください。
2. ZIP を展開します。Chrome で `chrome://extensions` を開き、**デベロッパーモード**を有効にして、**パッケージ化されていない拡張機能を読み込む**から `manifest.json` のあるフォルダーを選択します。
3. スマートフォンでは、Quetta など拡張機能の読み込みに対応したブラウザーを使用します。

更新後は拡張機能を再読み込みし、開いているウェブページも更新してください。通常、辞書の再取り込みは不要です。

> **ソースからのインストール：** **Code → Download ZIP** を使う場合は Python 3.10 以降を用意し、展開先で `python restore_distribution.py` を実行して、リポジトリに含まれない大容量ランタイムを復元します。Release の添付 ZIP では不要です。

## 2. 辞書を取り込む

1. [韓国語基礎辞典の公式ダウンロードページ](https://krdict.korean.go.kr/download/downloadPopup)から **JSON 形式の辞書 ZIP** を入手します。
2. 拡張機能の **エンジン / API 設定**で ZIP を選択して取り込みます。**辞書 ZIP の解凍は不要です。**

スマートフォンでの取り込みが遅い場合は、パソコンで SQLite に変換できます。

```sh
python python/backend/upstream/scripts/import_dictionary.py "path/to/dictionary.zip"
```

生成された `python/backend/upstream/hanja_dict.db` をスマートフォンに移し、同じ設定画面から取り込みます。

## 3. 注釈とコピー

1. 韓国語のページを開いて拡張機能のアイコンをクリックし、必要に応じて**漢字語**と**外来語**の注釈を有効にします。
2. **ページ全体を注釈**を押すか、テキストを選択して**選択範囲を注釈**、ページ内ツールバー、右クリックメニューを使用します。
3. **前回の注釈を取り消す**または**すべて元に戻す**で表示を復元できます。ツールバーを閉じた場合は、移動可能なフローティングボタンから再表示できます。
4. **テキスト選択・コピー**の設定で、表示中の本文、本文＋注釈、**元の韓国語のみ（初期設定）**、上部の注釈のみを選べます。

文字が動的に再描画されるサイトでは、**既存の注釈を復元**を有効にしておいてください。

## 4. 任意：AI による語義確認

辞書による注釈だけなら AI は不要です。曖昧な語義をモデルに確認させる場合は **エンジン / API 設定**でサービス、モデル、エンドポイント、API キーを設定し、接続テストと保存を行ってから**モデル審査**を有効にします。

- **通常の審査：** ローカル処理では解決できない語義をモデルで判別します。**全候補をモデル審査**にするとリクエスト数や費用が増える場合があります。
- **選択範囲の再審査：** テキストを選択して該当ボタンを押します。API の設定は必要ですが、通常の審査スイッチはオフでも使えます。
- **手動チャット審査：** 設定で有効にし、パネルのプロンプトをコピーまたはダウンロードしてチャットモデルへ送信します。返された完全な JSON を貼り付けるかファイルから読み込み、現在のバッチを検証して適用します。**API キーは不要**ですが辞書は必要です。
- 大きなタスクでは**バッチごとのコンテキスト容量**を調整できます。完了したバッチから表示したい場合は**順次注釈**を有効にしてください。

API 審査では対象のウェブページのテキストと辞書候補が設定したサービスに送信されます。プライバシーと料金に注意してください。

## 5. 問題が起きた場合

- **注釈が始まらない：** 辞書の取り込みを確認し、拡張機能の再読み込みとページの更新を行ってください。
- **更新前のエラーが出続ける：** `chrome://extensions` で再読み込みしてから、開いていたタブを更新してください。
- **手動審査が途中で止まった：** タブを開いたまま、各バッチの JSON を順に提出・検証してください。完了前にページを更新しないでください。

[ダウンロード（Releases）](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/hanja_dict.zip) · [プライバシー](PRIVACY.md) · [サードパーティー情報](../../packages/shared/THIRD_PARTY_NOTICES.md)
