# 장면 이미지 CLI 서버 v0.4.3

v0.4.3: Antigravity를 공식 stream-json 입출력 세션으로 실행하며 도구 오류와 image-generator 서브에이전트 대화 ID를 수집합니다. 부모 응답만 종료되고 파일이 없으면 같은 세션에서 기존 작업을 최대 두 번 추가 확인합니다. 전체 대기는 최대 10분입니다. PNG/JPEG의 파일 시그니처와 완료 마커 및 두 차례 크기/수정시각 일치를 확인하고 실제 형식으로 제공합니다. 현재 작업과 연결된 대화의 antigravity-cli/brain 및 기존 antigravity/brain 경로만 검색합니다.

실패한 안티그래비티 작업은 삭제하지 않고 사용자 데이터의 codex-scene-images/<작업 ID>/antigravity-diagnostic.json에 진단 내용을 보관합니다. 해당 작업 폴더에는 프롬프트와 참고 이미지 사본도 남으므로 필요 없어지면 정리할 수 있습니다. 실제 계정에서의 생성 성공은 추가 확인이 필요합니다.

v0.4.2: 최종 CLI 전송 단계에서 신체 구성 지시를 추가합니다. Codex와 Antigravity 모두 동일한 지시를 받으며, 실제 내장 이미지 생성 도구의 프롬프트에 포함하도록 요청합니다. 앉은 자세의 골반·엉덩이 부피와 지지, 팔다리 연결·소유 관계, 가림과 원근을 다룹니다. 실제 도구가 지시를 따르는 정도와 인체 오류 감소는 실계정 생성 비교가 필요합니다.

v0.4.1: 상대경로 사용자 데이터 폴더에서 레퍼런스 사진을 조회할 때 발생하던 sendFile 예외를 수정했습니다. 사진 조회의 파일 확인 및 예외 처리를 추가했습니다. 기존 사진과 목록은 그대로 사용합니다.

UI에서 선택한 엔진에 따라 Codex CLI 또는 공식 Antigravity CLI를 호출해 PNG를 저장합니다. 서버 플러그인 ID와 설치 폴더 이름은 기존 `codex-scene-image`를 유지합니다.

## 설치 / 업데이트

1. ZIP의 **index.mjs, antigravity.mjs, antigravity-session.mjs, references.mjs, generation-instructions.mjs**를 `plugins/codex-scene-image/`에 덮어씁니다. 새 파일 antigravity-session.mjs가 반드시 필요합니다.
2. 기존 UI v0.4.0 또는 UI/UX 수정본을 그대로 사용할 수 있습니다.
3. `config.yaml`에서 `enableServerPlugins: true`로 설정하고 실리태번 서버를 재시작한 뒤 브라우저를 새로고침합니다.
4. 사용할 CLI 하나를 서버 컴퓨터의 같은 OS 계정으로 설치하고 로그인합니다. Codex는 `codex login`, 안티그래비티는 `agy`를 한 번 실행해 로그인합니다.

관리자 계정에서 사용할 수 있습니다. 브라우저가 아닌 실리태번 서버 컴퓨터에서 CLI가 실행됩니다. 생성 작업당 별도 폴더를 사용하며, 실리태번 사용자 데이터 폴더의 `codex-scene-images/<작업 ID>/image.png`에 결과를 보관합니다. 채팅 파일은 수정하지 않습니다.

## 엔진별 호출

- **Codex:** 기존 `app-server` stdio 경로와 내장 이미지 생성 기능을 유지합니다. 모델 목록·지원 리즈닝도 기존처럼 읽습니다.
- **안티그래비티:** 공식 `agy models`로 모델을 읽고, `agy -p ... --output-format json --mode accept-edits --print-timeout 10m`으로 호출합니다. 모델을 고르면 `--model`로 전달합니다. 리즈닝은 CLI 기본값입니다. 긴 프롬프트는 작업 폴더의 `visual-brief.txt`로 전달해 Windows 명령행 길이 제한을 피합니다.

안티그래비티가 작업 폴더에 저장한 PNG 또는 해당 실행의 conversation_id에 대응하는 아티팩트 폴더에서 새로 생성된 PNG를 수집합니다. 다른 대화·과거 이미지·임의의 외부 경로와 심볼릭 링크를 수집하지 않습니다. PNG 헤더와 파일 크기를 확인한 후 미리보기를 제공합니다. 단순한 텍스트 성공 응답만으로 이미지 생성에 성공한 것으로 처리하지 않습니다.

이미지 생성 기능·로그인·권한이 없는 경우 오류를 표시합니다. 다른 엔진, 외부 API, 코드로 그림 그리기로 자동 대체하지 않습니다. 사용자 CLI 설정이나 로그인 파일은 변경하지 않습니다. CLI 실행은 셸 문자열을 사용하지 않습니다.

## 실행 파일 경로

- `ST_CODEX_EXECUTABLE`: codex.exe 또는 npm Codex의 bin/codex.js 절대 경로.
- `ST_ANTIGRAVITY_EXECUTABLE`: agy / agy.exe 실제 실행 파일 절대 경로. `.cmd`, `.bat`는 사용하지 않습니다.
- `ST_ANTIGRAVITY_DATA_DIR`: 안티그래비티의 데이터 경로를 직접 변경한 환경에서만 지정합니다. 기본은 `~/.gemini/antigravity`입니다. 이 설정은 아티팩트 수집 경로만 바꾸며 CLI 자체 설정은 변경하지 않습니다.

두 CLI 모두 서버 프로세스가 실행되는 OS 계정에서 로그인해야 합니다. 선택하지 않은 CLI는 설치하지 않아도 됩니다. 로그인한 계정 경로를 사용하도록 자식 프로세스의 명시적 API 키 환경 변수는 전달하지 않습니다.

## 공식 문서

- https://antigravity.google/docs/cli/headless/
- https://antigravity.google/docs/cli/reference/
- https://antigravity.google/docs/sdk/models/

## 검증 범위

모의 CLI 프로세스로 엔진별 모델 조회, Codex 호환성, `agy -p` 인수, 긴 프롬프트 보존, 결과 이미지 연결, 오류와 접근 권한을 검증했습니다. UI 이벤트 테스트로 선택 저장, 빠른 전환 시 응답 혼선 방지, 통신 오류 시 기존 작업 재조회도 확인했습니다. 실제 안티그래비티 계정의 이미지 생성은 제작 환경에 해당 CLI가 없어 실행 검증하지 못했습니다.
# v0.4.0 인물사진 레퍼런스

UI와 서버를 함께 업데이트하고 SillyTavern을 재시작하세요. 서버 폴더에 새 파일 `references.mjs`도 필요합니다.
사진·목록·채팅방 구성은 각 사용자 데이터 폴더의 `scene-references`에 저장됩니다. 브라우저 저장소는 사용하지 않습니다.
관리자 계정만 접근할 수 있습니다. 보관함 삭제는 다른 방의 연결도 제거하며 원본 사진도 삭제합니다. 이미 시작한 생성 작업의 사본은 유지됩니다.
참고 이미지는 작업별 JPEG 사본으로 전달합니다. Codex는 localImage 입력, Antigravity는 내장 generate_image의 ImagePaths 사용을 요청합니다.
실제 계정별 CLI 이미지 생성과 외모 일치율은 이 배포 환경에서 검증하지 못했습니다.

