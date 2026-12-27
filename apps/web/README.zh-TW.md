# 韓語網頁標註器

[简体中文](README.md) · **繁體中文** · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

[下載 Web v2.1.1 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip) · [v2.1.1 Release](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable)

在韓語網頁中顯示漢字詞與外來語的詞源標註，支援整頁、選取範圍，以及選用的大型語言模型審核。基本標註在瀏覽器內完成，不需要 API Key 或本機伺服器。

## 網頁版怎麼選

- [Web v2.1.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable) — 正式版不含本機 WSD 模型，適合日常閱讀。
- [Web v2.2.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.2.1) — 預覽版內建 WSD（詞義消歧）模型，能依上下文判斷同音漢字詞的義項。

**兩個版本都可選用大型語言模型（LLM）**。匯入詞典後，基本標註可完全在瀏覽器內完成。需要依上下文判斷詞義時，可透過 API 自動複核，也可將擴充功能產生的提示詞複製到聊天工具，再貼回模型的回覆。兩種方式都不需要內建 WSD。

> **首次標註整頁**
>
> 第一次點選「一鍵標註整頁」時，瀏覽器可能需要一些時間載入斷詞引擎和詞典資料。請保持頁面開啟，無須重複點選。載入後通常會快許多，重新啟動瀏覽器後可能需要再次載入。

### 模型來源

[Hanja-WSD Base (run6)](https://huggingface.co/LinkinShan/hanja-wsd-base) · [Evsio0n/hanja-wsd](https://github.com/Evsio0n/hanja-wsd) · [轉換說明](../../tools/hanja-wsd/NOTICE.md)

原模型及方法由 Qifeng Xu 提供。本專案將模型轉換為瀏覽器可用的 INT8 權重和 ONNX 計算圖。

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — 僅限非商業使用，散布時須署名並以相同方式分享。

## 1. 安裝擴充功能

1. 前往 [GitHub Releases](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip)，下載附件 **`Korean-Web-Annotator-v*.zip`**（完整安裝包），不要下載 GitHub 自動提供的 **Source code** ZIP。
2. 解壓縮。在 Chrome 開啟 `chrome://extensions`，啟用**開發人員模式**，點選**載入未封裝項目**，選擇含有 `manifest.json` 的資料夾。
3. 手機可使用支援載入擴充功能的瀏覽器（例如 Quetta）匯入解壓縮的擴充功能。

更新後，請重新載入擴充功能並重新整理已開啟的網頁。通常不需要重新匯入詞典。

> **從原始碼安裝：** 若使用 **Code → Download ZIP**，需安裝 Python 3.10+，並在解壓縮的目錄先執行 `python restore_distribution.py`，還原未納入原始碼儲存庫的大型執行環境檔案。Release 附件不需要此步驟。

## 2. 匯入詞典

1. 從[韓國國立國語院韓國語基礎詞典下載頁](https://krdict.korean.go.kr/download/downloadPopup)下載 **JSON 格式的詞典 ZIP**。
2. 開啟擴充功能的**引擎 / API 設定**，選取 ZIP 檔案並執行匯入。**不需要事先解壓縮詞典。**

如果手機匯入較慢，可先在電腦上轉換成 SQLite：

```sh
python python/backend/upstream/scripts/import_dictionary.py "詞典.zip"
```

將產生的 `python/backend/upstream/hanja_dict.db` 傳到手機，再於同一個設定頁面匯入。

## 3. 標註與複製

1. 開啟含有韓文的網頁，點選擴充功能圖示，依需要啟用**漢字詞**及**外來語**標註模式。
2. 點選**一鍵標註整頁**；也可選取文字後使用**標註所選文字**、網頁工具列或右鍵選單。
3. 使用**撤銷上次標註**或**還原全部**回復網頁顯示。工具列隱藏時，可點選可拖曳的懸浮球重新開啟。
4. 在**選取與複製文字時**設定複製內容：目前正文、正文加標註、**僅原始韓語（預設）**，或僅上方標註。

若動態網頁重新繪製後需要恢復已完成的標註，請保持**動態網頁相容：恢復已有標註**開啟。

## 4. 選用：大型語言模型審核

基本標註只需要詞典。若想用模型處理歧義，請開啟**引擎 / API 設定**，選擇服務商、模型與介面，填入 API Key，測試連線並儲存，接著啟用**選用模型審核**。

- **一般審核：** 將本機規則無法確定的候選交由模型判別。可自行啟用**全部交由模型審核**；呼叫次數和費用可能增加。
- **模型重審選取範圍：** 選取文字後點選對應按鈕，要求模型重新判斷該範圍；需設定 API，但可不開啟一般審核開關。
- **手動聊天審核：** 在設定中啟用後，複製或下載面板產生的提示詞，傳給聊天模型，再將完整 JSON 答案貼上或匯入面板，驗證並套用目前批次。**不需要 API Key**，但仍需詞典。
- 大型任務可在設定中調整每批上下文容量；若希望分批顯示結果，請開啟**邊完成邊標註**。

使用 API 審核時，相關網頁文字和候選會送至你設定的模型服務商；請留意隱私與費用。

## 5. 排除問題

- **按下標註沒有反應：** 確認詞典已匯入、擴充功能已重新載入，再重新整理網頁。
- **更新後仍有舊錯誤：** 在 `chrome://extensions` 重新載入擴充功能，再重新整理原網頁。
- **手動審核批次未完成：** 保持目前網頁開啟，逐批提交並驗證 JSON；完成前不要重新整理頁面。

[下載安裝包（Releases）](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/hanja_dict.zip) · [隱私政策](PRIVACY.md) · [第三方聲明](../../packages/shared/THIRD_PARTY_NOTICES.md)
