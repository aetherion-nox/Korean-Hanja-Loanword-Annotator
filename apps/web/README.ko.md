# 한국어 웹 주석 도구

[简体中文](README.md) · [繁體中文](README.zh-TW.md) · [English](README.en.md) · [日本語](README.ja.md) · **한국어**

[Web v2.1.1 ZIP 받기](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip) · [v2.1.1 Release](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable)

한국어 웹 페이지에 한자어와 외래어의 원어를 표시합니다. 페이지 전체 및 선택 영역의 기본 주석 처리는 브라우저에서 실행되며, 필요하면 AI로 애매한 사전 항목을 검토할 수 있습니다. 기본 기능에는 API 키나 로컬 서버가 필요하지 않습니다.

## 웹 버전 선택

- [Web v2.1.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.1.1-stable) — 일반적인 읽기에 적합한 정식 버전에는 로컬 WSD 모델이 포함되지 않습니다.
- [Web v2.2.1](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/tag/web-v2.2.1) — 사전 출시 버전에는 문맥을 바탕으로 발음이 같은 한자어의 뜻을 구별하는 어휘 의미 중의성 해소(WSD) 모델이 포함됩니다.

**두 버전 모두 대규모 언어 모델(LLM) 검토를 선택할 수 있습니다.** 사전을 가져오면 기본 주석 처리는 브라우저 안에서만 할 수 있습니다. 문맥에 맞는 뜻을 고를 때는 API로 자동 검토하거나 확장 프로그램이 만든 프롬프트를 채팅 도구에 복사한 뒤 답변을 확장 프로그램에 붙여넣으세요. 두 방법 모두 내장 WSD 모델 없이 사용할 수 있습니다.

> **첫 페이지 전체 주석**
>
> 처음 **페이지 전체 주석**을 누르면 형태소 분석기와 사전 데이터를 불러오는 데 시간이 걸릴 수 있습니다. 여러 번 누르지 말고 페이지를 열어 둔 채 기다려 주세요. 다음 페이지부터는 보통 더 빨라집니다. 브라우저를 다시 시작하면 다시 불러올 수 있습니다.

### 모델 출처

[Hanja-WSD Base (run6)](https://huggingface.co/LinkinShan/hanja-wsd-base) · [Evsio0n/hanja-wsd](https://github.com/Evsio0n/hanja-wsd) · [변환 안내](../../tools/hanja-wsd/NOTICE.md)

원본 모델과 방법은 Qifeng Xu가 개발했습니다. 이 프로젝트에서는 브라우저용으로 INT8 가중치와 ONNX 그래프로 변환했습니다.

[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) — 비영리 용도로만 사용할 수 있습니다. 재배포 시 저작자 표시 및 동일 조건 변경 허락이 필요합니다.

## 1. 확장 프로그램 설치

1. [GitHub Releases](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/Korean-Web-Annotator-v2.1.1.zip)에서 첨부된 **`Korean-Web-Annotator-v*.zip`**(전체 설치 패키지)을 다운로드하세요. GitHub에서 자동으로 제공하는 **Source code** ZIP은 사용하지 마세요.
2. ZIP 압축을 풉니다. Chrome에서 `chrome://extensions`를 열고 **개발자 모드**를 켠 다음 **압축해제된 확장 프로그램 로드**로 `manifest.json`이 있는 폴더를 선택합니다.
3. 휴대폰에서는 Quetta처럼 확장 프로그램을 불러올 수 있는 브라우저를 사용합니다.

업데이트한 뒤 확장 프로그램을 다시 로드하고 기존에 열려 있던 웹 페이지도 새로 고치세요. 일반적으로 사전을 다시 가져올 필요는 없습니다.

> **소스에서 설치:** **Code → Download ZIP**을 사용하는 경우 Python 3.10 이상을 설치하고, 압축을 푼 디렉터리에서 `python restore_distribution.py`를 실행해 저장소에 포함되지 않은 대용량 런타임을 복원해야 합니다. Release 첨부 ZIP에는 이 과정이 필요하지 않습니다.

## 2. 사전 가져오기

1. [한국어기초사전 공식 다운로드 페이지](https://krdict.korean.go.kr/download/downloadPopup)에서 **JSON 형식의 사전 ZIP**을 다운로드합니다.
2. 확장 프로그램의 **엔진 / API 설정**에서 ZIP을 선택해 가져옵니다. **사전 ZIP은 미리 압축 해제하지 마세요.**

휴대폰에서 가져오기가 느리다면 컴퓨터에서 SQLite로 변환할 수 있습니다.

```sh
python python/backend/upstream/scripts/import_dictionary.py "path/to/dictionary.zip"
```

생성된 `python/backend/upstream/hanja_dict.db`를 휴대폰으로 전송하고 같은 설정 화면에서 가져오세요.

## 3. 주석과 복사

1. 한국어 웹 페이지에서 확장 프로그램 아이콘을 클릭하고 필요에 따라 **한자어**와 **외래어** 주석을 켭니다.
2. **페이지 전체 주석**을 누르거나 텍스트를 선택한 뒤 **선택 영역 주석**, 페이지 도구 모음 또는 오른쪽 클릭 메뉴를 사용합니다.
3. **이전 주석 실행 취소** 또는 **모두 복원**으로 원래 표시로 되돌릴 수 있습니다. 도구 모음을 닫았다면 드래그할 수 있는 플로팅 버튼을 눌러 다시 열 수 있습니다.
4. **텍스트 선택 및 복사**에서 현재 본문, 본문과 주석, **원래 한국어만(기본값)**, 위쪽 주석만 중 복사 방식을 선택합니다.

텍스트를 동적으로 다시 그리는 사이트에서는 **기존 주석 복원**을 켜두세요.

## 4. 선택 기능: AI 검토

사전 기반 주석만 사용할 때는 AI가 필요하지 않습니다. 중의적 단어를 모델로 검토하려면 **엔진 / API 설정**에서 제공 업체, 모델, 엔드포인트, API 키를 설정하고 연결 테스트 및 저장 후 **선택적 모델 검토**를 켭니다.

- **일반 검토:** 로컬에서 해결하지 못한 모호성을 모델이 판별합니다. **모든 후보 모델 검토**를 켜면 요청량과 비용이 늘어날 수 있습니다.
- **선택 영역 다시 검토:** 텍스트를 선택하고 해당 버튼을 누릅니다. API 설정은 필요하지만 일반 검토 스위치는 꺼져 있어도 됩니다.
- **수동 채팅 검토:** 설정에서 켠 뒤 패널의 프롬프트를 복사하거나 다운로드하여 채팅 모델에 보냅니다. 전체 JSON 응답을 붙여넣거나 파일로 가져와 현재 배치를 검증하고 적용합니다. **API 키는 필요 없지만** 사전은 필요합니다.
- 큰 작업에서는 **배치별 컨텍스트 용량**을 조절할 수 있습니다. 완료된 배치부터 표시하려면 **완료되는 대로 주석 표시**를 켜세요.

API 검토 시 관련 웹 페이지 텍스트와 사전 후보가 설정한 모델 서비스로 전송됩니다. 개인정보 보호와 API 요금에 주의하세요.

## 5. 문제 해결

- **주석이 시작되지 않음:** 사전 가져오기 여부를 확인하고 확장 프로그램 및 웹 페이지를 새로 고치세요.
- **업데이트 후에도 예전 오류가 발생함:** `chrome://extensions`에서 확장 프로그램을 다시 로드한 다음 열려 있던 탭도 새로 고치세요.
- **수동 검토 배치가 남아 있음:** 탭을 열린 상태로 두고 각 배치의 JSON을 제출·검증하세요. 완료 전에 페이지를 새로 고치지 마세요.

[다운로드 (Releases)](https://github.com/aetherion-nox/Korean-Hanja-Loanword-Annotator/releases/download/web-v2.1.1-stable/hanja_dict.zip) · [개인정보 처리방침](PRIVACY.md) · [서드파티 고지](../../packages/shared/THIRD_PARTY_NOTICES.md)
