# 한국어 주석: 한자어와 외래어

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · [English](README.en.md) · [日本語](README.ja.md) · **한국어**

한국어 글에 **한자어의 한자**(경제 → 經濟)와 외래어의 원어 표기(커피 → coffee)를 달아 주는 Chrome / Edge 확장 프로그램입니다. 한국어를 공부하거나 국한문혼용 문서를 읽을 때 쓸 수 있습니다. 웹, EPUB, SRT는 따로 설치할 수 있습니다.

## 빠르게 선택하기

| 확장 프로그램 | 용도 | ZIP 바로 받기 | 안내서 |
| --- | --- | --- | --- |
| 웹 버전 | 한국어 웹페이지를 읽으면서 본문에서 한자와 외래어 원어를 확인합니다. | [Web v2.1.1 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip) | [자세한 사용법](apps/web/README.md) |
| EPUB 버전 | 한국어 전자책 전체에 주석을 달고 장 구성을 유지한 EPUB을 내보냅니다. | [EPUB v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/epub-v2.0.7/Korean-EPUB-Annotator-v2.0.7.zip) | [자세한 사용법](apps/epub/README.md) |
| SRT 자막 버전 | 한국어 또는 이중 언어 자막에 주석을 달고 시간 정보와 다른 언어의 줄은 유지합니다. | [SRT v2.0.7 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/srt-v2.0.7/Korean-SRT-Annotator-v2.0.7.zip) | [자세한 사용법](apps/srt/README.md) |

## 웹 버전 선택

- [Web v2.1.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable) — 일반적인 읽기에 적합한 정식 버전에는 로컬 WSD 모델이 포함되지 않습니다.
- [Web v2.2.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.2.1) — 사전 출시 버전에는 문맥을 바탕으로 발음이 같은 한자어의 뜻을 구별하는 어휘 의미 중의성 해소(WSD) 모델이 포함됩니다.

**두 버전 모두 대규모 언어 모델(LLM) 검토를 선택할 수 있습니다.** 사전을 가져오면 기본 주석 처리는 브라우저 안에서만 할 수 있습니다. 문맥에 맞는 뜻을 고를 때는 API로 자동 검토하거나 확장 프로그램이 만든 프롬프트를 채팅 도구에 복사한 뒤 답변을 확장 프로그램에 붙여넣으세요. 두 방법 모두 내장 WSD 모델 없이 사용할 수 있습니다.

> **첫 페이지 전체 주석**
>
> 처음 **페이지 전체 주석**을 누르면 형태소 분석기와 사전 데이터를 불러오는 데 시간이 걸릴 수 있습니다. 여러 번 누르지 말고 페이지를 열어 둔 채 기다려 주세요. 다음 페이지부터는 보통 더 빨라집니다. 브라우저를 다시 시작하면 다시 불러올 수 있습니다.

### 모델 출처

[Hanja-WSD Base (run6)](https://huggingface.co/LinkinShan/hanja-wsd-base) · [Evsio0n/hanja-wsd](https://github.com/Evsio0n/hanja-wsd) · [변환 안내](tools/hanja-wsd/NOTICE.md)

원본 모델과 방법은 Qifeng Xu가 개발했습니다. 이 프로젝트에서는 브라우저용으로 INT8 가중치와 ONNX 그래프로 변환했습니다.

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — 비영리 용도로만 사용할 수 있습니다. 재배포 시 저작자 표시 및 동일 조건 변경 허락이 필요합니다.

## 팝업 사전과 무엇이 다른가요?

단어마다 사전을 열지 않아도 본문에서 바로 주석을 볼 수 있습니다. 한글을 무조건 한자로 바꾸지 않고 사전과 문맥으로 뜻을 구분합니다. 로컬 주석에는 API가 필요 없고, 필요할 때만 모델 검토를 켤 수 있습니다.

## 설치 및 업데이트

1. 위 표에서 필요한 ZIP을 직접 내려받아 압축을 풉니다.
2. Chrome 또는 Edge의 확장 프로그램 관리 화면에서 개발자 모드를 켜고, 압축을 푼 확장 프로그램을 로드하는 메뉴에서 `manifest.json`이 있는 폴더를 선택합니다.
3. 업데이트할 때는 먼저 백업한 후 기존 확장 프로그램 폴더의 파일을 교체하고 다시 로드합니다. 다른 폴더에서 로드하면 확장 프로그램 ID가 바뀌어 기존 설정이나 사전을 읽지 못할 수 있습니다.

## 사전

미리 만든 사전 ZIP의 압축을 풀어 DB 파일을 가져오거나, 국립국어원의 공식 JSON 사전 ZIP을 그대로 가져올 수 있습니다.

- [미리 만든 사전 ZIP](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/hanja_dict.zip)
- [공식 사전 받기](https://krdict.korean.go.kr/download/downloadPopup)

## 모델 검토 (선택)

사전을 가져오면 기본 주석에는 API가 필요 없습니다. 애매한 단어는 API나 수동 채팅으로 검토할 수 있으며, 공유해도 되는 텍스트만 선택한 서비스에 보내세요.

## 구조

세 확장 프로그램은 하나의 저장소에서 관리하지만 설치와 릴리스는 각각 독립적입니다. 공통 패키지: [`packages/core`](packages/core) · [`packages/dictionary`](packages/dictionary) · [`packages/llm`](packages/llm).

[빌드·테스트·릴리스](docs/build-and-release.md)

## 감사의 말

Kiwi, Pyodide, fflate 프로젝트와 《한국어기초사전》을 편찬한 국립국어원에 감사드립니다. 배포용 사전의 텍스트 데이터에는 [CC BY-SA 2.0 KR](https://creativecommons.org/licenses/by-sa/2.0/kr/)이 적용됩니다.

[Arrow36 / Hangul-Hanja-mixed-script](https://github.com/Arrow36/Hangul-Hanja-mixed-script)에 감사드립니다. 이 프로젝트는 해당 프로젝트의 한국어 한자 변환 및 사전 처리 코드 일부를 가져와 수정했습니다. 재사용한 코드에는 GPL-3.0이 적용됩니다.

[제3자 고지](packages/shared/THIRD_PARTY_NOTICES.md) · [Arrow36 라이선스](packages/shared/third_party/Arrow36-LICENSE.txt)

## 라이선스

이 프로젝트의 자체 소스 코드는 [GNU GPL 버전 3에 한해](LICENSE) 제공됩니다. 제3자 구성 요소와 사전 데이터에는 각각의 라이선스가 적용됩니다.
