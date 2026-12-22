# server/AGENTS.md

## Module Context

Bun 런타임에서 실행되는 AI API 프록시. 브라우저 코드(`src/`)와 별개 런타임이며, Vite 개발 서버가 `/api`를 `http://localhost:3002`로 프록시한다 (`vite.config.ts:9-14`).

## Tech Stack & Constraints

- 런타임 API는 `Bun.serve`, `process.env`, 전역 `fetch`만 사용한다. 외부 HTTP 클라이언트나 SDK 의존성을 추가하지 않는다 (현재 `fetch` 직접 호출, `server/index.ts:69,101`).
- 포트 3002는 `server/index.ts:139`와 `vite.config.ts`에 각각 하드코딩되어 있다. 바꾸려면 두 곳을 함께 수정한다.
- `bun --watch run server/index.ts`로 실행된다. 환경변수는 Bun이 `.env`를 자동 로드한다.

## Implementation Patterns

- 순수 로직은 `server/<이름>.ts` + `server/<이름>.test.ts` 쌍으로 분리한다 (`generator.ts`, `fallback.ts`, `stream.ts`). `index.ts`에서 import해서 사용한다.
- 프로바이더 호출 함수는 `callAnthropic`, `callGoogle` 형태로 `(prompt, apiKey) => Promise<string>`을 반환한다. 새 프로바이더는 `Provider` 타입(`server/index.ts:57`), `ENV_KEYS`, `/api/config` 응답, `src/types/index.ts`, `src/App.tsx`의 `PROVIDER_CONFIG`를 함께 수정한다.
- **스트리밍 경로:** `POST /api/generate/stream`은 `openAnthropicStream`, `openGoogleStream`(`(prompt, apiKey, signal) => Promise<OpenedStream>`)으로 업스트림 SSE를 연다. `stream.ts`가 SSE 파싱(`readSseData`), 프로바이더별 델타 추출(`anthropicDelta`, `googleDelta`)과 종료 신호 판정(`anthropicIsEnd`, `googleIsEnd`), 이벤트 변환(`streamEvents`), NDJSON 바이트 변환(`toNdjsonStream`), 에러 변환(`describeError`)을 맡고, `index.ts`의 `toEventStream`은 이를 연결하고 업스트림 `abort`만 넘긴다. 새 프로바이더의 스트림 델타 추출도 `stream.ts`에 순수 함수로 추가한다.
- **응답 형식:** 스트림 응답은 줄바꿈으로 구분된 JSON(NDJSON, `application/x-ndjson`)이다. 이벤트는 `delta`(코드 조각) → `done`(`ensureRenderCall(stripCodeFences(...))`을 거친 최종 코드) 또는 `error`다. 클라이언트 파서는 `src/utils/streamEvents.ts`이며, 이벤트 형태를 바꾸면 두 파일과 테스트를 함께 수정한다.
- **완료 조건:** `done`은 프로바이더의 종료 신호(Anthropic `message_stop`, Google `finishReason`)를 본 뒤에만 나간다. 신호 없이 업스트림이 끊기면 `error`로 끝낸다. 새 프로바이더도 종료 신호 판정 함수를 함께 추가한다.
- **취소:** 클라이언트가 연결을 끊으면 `toNdjsonStream`의 `cancel()`이 `abort` 콜백으로 업스트림 `fetch`를 중단하고 이벤트 생성을 멈춘다. 새 업스트림 호출에는 `signal`을 반드시 전달한다.
- 모든 응답에 `CORS_HEADERS`를 붙인다 (`Response.json(..., { headers: CORS_HEADERS })`). 새 응답을 추가할 때 누락하지 마라.

## Testing Strategy

```bash
bun run test server          # 서버 테스트만
```

- 테스트는 vitest이며 환경은 jsdom이다 (`vite.config.ts:17`). 서버 순수 함수 테스트에는 영향이 없다.
- `index.ts`는 import하는 순간 서버가 기동하므로 테스트에서 import하지 않는다. 테스트가 필요한 로직은 별도 모듈로 뽑는다.
- 테스트 이름은 한국어 문장으로 쓴다 (`server/generator.test.ts` 참고).

## Local Golden Rules

- **Asymmetry (스트림 경로):** 스트림 경로는 `anthropicDelta`(`stop_reason === 'max_tokens'`)와 `googleDelta`(`MAX_TOKENS`) 모두 잘림을 검사한다. 반면 `callAnthropic`(비스트림)은 여전히 검사하지 않는다. 모델 폴백도 스트림에서는 스트림을 연 시점(첫 응답 전)까지만 적용되고, 스트림 도중 실패는 `error` 이벤트로 끝난다.
- **Asymmetry:** `callGoogleModel`만 `finishReason === 'MAX_TOKENS'`를 검사하고 한국어 에러를 던진다 (`server/index.ts:122-125`). `callAnthropic`은 `stop_reason`을 확인하지 않아 잘린 코드가 그대로 반환될 수 있다. Anthropic 경로를 수정할 때 이 차이를 인지한다.
- **Double Defense:** `withModelFallback`은 모든 에러를 삼키고 다음 모델을 시도한다 (`server/fallback.ts:12-19`). 4xx(잘못된 키)도 폴백 대상이 되어 마지막 에러만 노출된다. 에러 종류별 분기를 추가하려면 `fallback.test.ts`를 먼저 갱신한다.
- **Security Boundary:** `resolveApiKey`는 클라이언트 키를 서버 `.env` 키보다 우선한다 (`server/index.ts:65`). 키 값은 응답, 로그, 에러 메시지에 절대 포함하지 않는다. `console.log`에 요청 본문이나 URL을 찍지 마라.
- **Hard Constraint:** 에러 매핑은 `stream.ts`의 `describeError`가 상태 코드 문자열(`503`, `429`) 포함 여부로 분기하고, `toErrorResponse`(`/api/generate`와 `/api/generate/stream` 공용)와 스트림 `error` 이벤트가 함께 쓴다. 업스트림 에러를 `throw new Error(...)`로 만들 때 상태 코드를 메시지에 넣는다. 스트림 도중 에러는 HTTP 200으로 오므로 `anthropicDelta`가 `overloaded_error`는 `503`, `rate_limit_error`는 `429`를 메시지에 넣어 던진다.
- **Security Boundary (에러 메시지):** `describeError`는 `^(Claude|Gemini) API error: \d{3}$` 형식과 서버가 정한 고정 한국어 문구(`SAFE_MESSAGES`)만 그대로 통과시키고, 그 외 예외(fetch 실패, URL이 섞인 메시지 등)는 고정 문구로 바꾼다. 업스트림 URL(Google은 쿼리에 키 포함)이 응답으로 새지 않게 하려는 장치이므로 우회하지 마라.
- **Test Boundary:** `stream.test.ts`가 SSE 파싱, 델타 추출, 종료 신호, `describeError`, `streamEvents`, `toNdjsonStream`(취소 시 abort·이벤트 중단)을 검증한다. `openAnthropicStream`/`openGoogleStream`/`toEventStream`은 `index.ts`에 있어 테스트 밖이므로, 수정하면 `bun run dev`로 직접 확인한다.
- **Test Boundary:** `stripCodeFences`는 한 줄에 `\`\`\``가 문장 끝에 붙은 경우만 닫는 펜스로 처리한다 (`server/generator.ts:230`, 정규식 `` ```$ ``). 이 정규식을 바꾸면 `server/generator.test.ts` 세 케이스를 모두 확인한다.
