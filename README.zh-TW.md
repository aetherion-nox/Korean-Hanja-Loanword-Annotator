# 韓語標註器：漢字詞與外來語

[简体中文](README.md) · **繁體中文** · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

在韓語原文中標註**漢字詞**與外來語詞源，例如給 경제 標上 經濟、給 커피 標上 coffee。適合學韓語、讀原文，或練習讀韓文漢字混用（국한문혼용）。網頁、EPUB 和 SRT 是三個獨立的 Chrome / Edge 擴充功能，只需安裝你要用的版本。

## 快速選擇

| 擴充功能 | 適用情境 | 直接下載 | 詳細指南 |
| --- | --- | --- | --- |
| 網頁版 | 閱讀韓語網頁時直接查看漢字和外來語原詞。 | [Web v2.0.15 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.0.15-stable/Korean-Web-Annotator-v2.0.15.zip) | [詳細說明](apps/web/README.md) |
| EPUB 版 | 標註整本韓語電子書，保留章節結構並匯出 EPUB。 | [EPUB v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/epub-v2.0.7/Korean-EPUB-Annotator-v2.0.7.zip) | [詳細說明](apps/epub/README.md) |
| SRT 字幕版 | 標註韓語或雙語字幕，保留時間軸和其他語言行。 | [SRT v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/srt-v2.0.7/Korean-SRT-Annotator-v2.0.7.zip) | [詳細說明](apps/srt/README.md) |

## 和彈出式詞典有什麼不同？

標註直接顯示在原文裡，不必逐詞點開查詢。遇到同形詞時，可依詞典與上下文判斷，而不是把所有諺文一律轉成漢字。本機標註不用 API，也可選擇開啟模型複核。

## 安裝與升級

1. 使用上方表格的連結直接下載 ZIP 並解壓縮。
2. 在 Chrome 或 Edge 的擴充功能管理頁開啟「開發人員模式」，選擇「載入未封裝項目」，再選取含有 `manifest.json` 的資料夾。
3. 從舊版升級時請先備份，在原本的擴充功能資料夾取代檔案，再按「重新載入」。改用另一個資料夾可能會變更擴充功能 ID，因而讀不到原有設定與詞典。

## 詞典

下載預製詞典並解壓縮，匯入其中的 DB；也可以直接匯入韓國國立國語院的官方 JSON 詞典 ZIP。

- [預製詞典 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.0.15-stable/hanja_dict.zip)
- [官方詞典下載](https://krdict.korean.go.kr/download/downloadPopup)

## 選用：模型複核

匯入詞典後即可在本機完成基本標註，不需 API。遇到疑難詞時，可選用 API 或手動聊天複核；只將願意分享的文字送給所選服務。

## 架構

三個擴充功能獨立安裝和發布，原始碼共用同一個儲存庫。共用三個主要模組：標註核心 [`packages/core`](packages/core)、詞典 [`packages/dictionary`](packages/dictionary)、模型複核 [`packages/llm`](packages/llm)。

[建置、測試與發布](docs/build-and-release.md)

## 致謝

感謝 Kiwi、Pyodide、fflate 專案，以及韓國國立國語院編纂的《韓國語基礎詞典》。預製詞典的文字資料採用 [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/)。

感謝 [Arrow36 / Hangul-Hanja-mixed-script](https://github.com/Arrow36/Hangul-Hanja-mixed-script)。本專案沿用並改編其中部分韓語漢字轉換及詞典處理程式碼；沿用的程式碼仍受 GPL-3.0 條款約束。

[第三方聲明](packages/shared/THIRD_PARTY_NOTICES.md) · [Arrow36 授權條款](packages/shared/third_party/Arrow36-LICENSE.txt)

## 授權條款

本專案自有原始碼採用 [GNU GPL‑3.0（僅第 3 版）](LICENSE)。第三方元件與詞典資料仍適用各自的授權條款。
