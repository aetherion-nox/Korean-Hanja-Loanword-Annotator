# 韩语标注器：汉字词与外来语

**简体中文** · [繁體中文](README.zh-TW.md) · [English](README.en.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

阅读韩语时，直接在原文中看汉字和外来语的原词。例如，경제 显示为「經濟」，上方保留韩文读音；커피 上方显示 coffee。适合韩语学习、原文阅读，以及想看懂韩文汉字混用（국한문혼용）的读者。网页、EPUB 和 SRT 是三个独立的 Chrome / Edge 扩展，只装你需要的那个。

## 快速选择

| 扩展 | 适用场景 | 直接下载 | 详细指南 |
| --- | --- | --- | --- |
| 网页版 | 在韩语网页上边读边看汉字和外来语原词。 | [Web v2.1.1 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip) | [详细说明](apps/web/README.md) |
| EPUB 版 | 标注整本韩语电子书，保留章节结构并导出 EPUB。 | [EPUB v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/epub-v2.0.7/Korean-EPUB-Annotator-v2.0.7.zip) | [详细说明](apps/epub/README.md) |
| SRT 字幕版 | 标注韩语或双语字幕，保留时间轴和其他语言行。 | [SRT v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/srt-v2.0.7/Korean-SRT-Annotator-v2.0.7.zip) | [详细说明](apps/srt/README.md) |

## 网页版怎么选

- [Web v2.1.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable) — 正式版不含本地 WSD 模型，适合日常阅读。
- [Web v2.2.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.2.1) — 预发布版内置 WSD（词义消歧）模型，能根据上下文帮你判断同音汉字词该选哪个义项。

**两个版本都可以选择使用大语言模型（LLM）**。导入词典后，基础标注可完全在浏览器内完成。需要结合上下文判断词义时，可以通过 API 自动复核，也可以把扩展生成的提示词复制到聊天工具，再将模型回复粘贴回扩展。即使不安装内置 WSD 的预发布版，也能使用这两种方式。

> **首次标注整页**
>
> 第一次点击「标注整页」（扩展弹窗中的「一键标注整页」）后，浏览器可能需要一段时间加载分词引擎和词典数据。请保持页面打开，等待初始化完成，无需重复点击。引擎加载后，再标注其他网页通常会快很多。重启浏览器后，首次使用可能需要重新加载。

### 模型来源

[Hanja-WSD Base (run6)](https://huggingface.co/LinkinShan/hanja-wsd-base) · [Evsio0n/hanja-wsd](https://github.com/Evsio0n/hanja-wsd) · [转换说明](tools/hanja-wsd/NOTICE.md)

原模型及方法由 Qifeng Xu 提供。本项目将模型转换为浏览器可用的 INT8 权重和 ONNX 计算图。

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — 仅限非商业使用，分发时须署名并按相同方式共享。

## 和词典弹窗有什么区别？

不用逐词点开查询：标注直接跟着原文走。遇到同形词时，可用词典和上下文判断，不把每段谚文都机械转成汉字。纯本地标注不需要 API，模型复核可选。

## 安装和升级

1. 从表格下载正式版 ZIP，或在网页预发布版页面下载扩展 ZIP，然后解压。
2. 打开 Chrome 或 Edge 的扩展管理页，启用「开发者模式」，选择「加载已解压的扩展程序」，再选包含 `manifest.json` 的文件夹。
3. 从旧版升级时先备份，使用原来的扩展文件夹替换文件，再点「重新加载」。另选文件夹加载可能会改变扩展 ID，读不到原配置和词典。

## 词典

下载预制词典并解压，导入其中的 DB；也可直接导入韩国国立国语院的官方 JSON 词典 ZIP。

- [预制词典 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/hanja_dict.zip)
- [官方词典下载](https://krdict.korean.go.kr/download/downloadPopup)

## 可选：模型审核

导入词典后可仅用本地规则，无需 API。开启模型审核后，可用 API 或手动聊天复核疑难词；只把愿意分享的材料交给所选服务。

## 架构

三个独立安装、独立发布的扩展共用一个仓库。共用三个主要模块：标注核心 [`packages/core`](packages/core)、词典 [`packages/dictionary`](packages/dictionary)、模型审核 [`packages/llm`](packages/llm)。

[构建、测试与发布](docs/build-and-release.md)

## 致谢

感谢 Kiwi、Pyodide 和 fflate 项目，以及韩国国立国语院编纂的《韩国语基础词典》。预制词典的文本数据遵循 [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/)。

感谢 [Arrow36 / Hangul-Hanja-mixed-script](https://github.com/Arrow36/Hangul-Hanja-mixed-script)。本项目复用并改编了其部分韩语汉字转换及词典处理代码；所复用代码仍受 GPL-3.0 条款约束。

[第三方声明](packages/shared/THIRD_PARTY_NOTICES.md) · [Arrow36 许可证](packages/shared/third_party/Arrow36-LICENSE.txt)

## 许可证

本项目自有源代码采用 [GNU GPL‑3.0（仅第 3 版）](LICENSE)。第三方组件和词典数据仍按各自的许可使用。
