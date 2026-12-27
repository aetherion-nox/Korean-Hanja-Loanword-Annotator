# Korean Annotator: Hanja & Loanwords

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · **English** · [日本語](README.ja.md) · [한국어](README.ko.md)

A **Korean Hanja annotator** for Chrome and Edge, built for reading Korean in context. It adds Hanja to Sino-Korean words (경제 → 經濟) and shows original loanword spellings (커피 → coffee). Useful for Korean language learning and mixed Hangul–Hanja reading (국한문혼용). The Web, EPUB, and SRT subtitle extensions install independently.

## Quick start

| Extension | Choose it for | Direct download | Guide |
| --- | --- | --- | --- |
| Web | Read Korean web pages with in-text Hanja and original loanword spellings. | [Web v2.1.1 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip) | [Product guide](apps/web/README.md) |
| EPUB | Annotate a whole Korean ebook and export a new EPUB with its chapter structure. | [EPUB v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/epub-v2.0.7/Korean-EPUB-Annotator-v2.0.7.zip) | [Product guide](apps/epub/README.md) |
| SRT subtitles | Annotate Korean or bilingual subtitles while keeping timecodes and other languages. | [SRT v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/srt-v2.0.7/Korean-SRT-Annotator-v2.0.7.zip) | [Product guide](apps/srt/README.md) |

## Choose a web edition

- [Web v2.1.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable) — The stable version supports everyday reading without a bundled WSD model.
- [Web v2.2.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.2.1) — The pre-release includes a local word sense disambiguation (WSD) model that uses context to distinguish Hanja words with the same Korean reading.

**Both editions support optional large language model (LLM) review.** After importing a dictionary, you can annotate locally in the browser. For help choosing a meaning in context, connect an API for automatic review or copy the generated prompt into a chat tool and paste the reply back into the extension. Neither option requires the bundled WSD model.

> **First full-page annotation**
>
> The first time you click **Annotate entire page**, the browser may take a while to load the tokenizer and dictionary data. Keep the page open and wait. One click is enough. Subsequent pages usually start faster, though restarting the browser may require another load.

### Model credits

[Hanja-WSD Base (run6)](https://huggingface.co/LinkinShan/hanja-wsd-base) · [Evsio0n/hanja-wsd](https://github.com/Evsio0n/hanja-wsd) · [Conversion notes](tools/hanja-wsd/NOTICE.md)

Qifeng Xu developed the original model and method. This project converted the model to INT8 weights and ONNX graphs for use in the browser.

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — Noncommercial use only. Redistribution requires attribution and sharing under the same license.

## How is it different from a pop-up dictionary?

Annotations appear in the text instead of in a pop-up you have to open for every word. Unlike a blanket Hangul-to-Hanja converter, it uses dictionary entries and context to choose readings. Sino-Korean annotation can run locally without an API, with optional model review for ambiguous cases.

## Install or upgrade

1. Download the ZIP directly from the table above and extract it.
2. In Chrome or Edge, open the Extensions page, enable Developer mode, and choose Load unpacked. Select the folder containing `manifest.json`.
3. When upgrading, back up and replace the files in the existing extension folder, then select Reload. Loading a different folder can change the extension ID, leaving your existing settings and dictionaries inaccessible from the new installation.

## Dictionaries

Extract the prebuilt ZIP and import the DB file. Alternatively, import the official Korean Basic Dictionary JSON ZIP directly.

- [Prebuilt dictionary ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/hanja_dict.zip)
- [Official dictionary download](https://krdict.korean.go.kr/download/downloadPopup)

## Optional model review

After importing a dictionary, basic annotation runs locally without an API. Use API or manual chat review for ambiguous words. Share text only with a service you trust.

## Architecture

Three independently installed and released extensions share one repository. The shared packages are [`packages/core`](packages/core), [`packages/dictionary`](packages/dictionary), and [`packages/llm`](packages/llm).

[Build, test and release](docs/build-and-release.md)

## Acknowledgments

Thanks to the Kiwi, Pyodide, and fflate projects, and to Korea’s National Institute of Korean Language for the Korean Basic Dictionary. Text data in the prebuilt dictionary is licensed under [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/).

Thanks to [Arrow36 / Hangul-Hanja-mixed-script](https://github.com/Arrow36/Hangul-Hanja-mixed-script). This project incorporates and adapts parts of its Korean Hanja conversion and dictionary-processing code. The reused code remains subject to GPL-3.0.

[Third-party notices](packages/shared/THIRD_PARTY_NOTICES.md) · [Arrow36 license](packages/shared/third_party/Arrow36-LICENSE.txt)

## License

The project’s own source code is licensed under the [GNU GPL, version 3 only](LICENSE). Third-party components and dictionary data remain under their respective licenses.
