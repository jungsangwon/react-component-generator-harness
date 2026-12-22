# server/AGENTS.md

## Module Context

Bun 런타임에서 실행되는 AI API 프록시. 브라우저 코드(`src/`)와 별개 런타임이며, Vite 개발 서버가 `/api`를 `http://localhost:3002`로 프록시한다 (`vite.config.ts:9-14`).

## Tech Stack & Constraints

- 런타임 API는 `Bun.serve`, `process.env`, 전역 `fetch`만 사용한다. 외부 HTTP 클라이언트나 SDK 의존성을 추가하지 않는다 (현재 `fetch` 직접 호출, `server/index.ts:69,101`).
- 포트 3002는 `server/index.ts:139`와 `vite.config.ts`에 각각 하드코딩되어 있다. 바꾸려면 두 곳을 함께 수정한다.
- `bun --watch run server/index.ts`로 실행된다. 환경변수는 Bun이 `.env`를 자동 로드한다.

## Implementation Patterns

- 순수 로직은 `server/<이름>.ts` + `server/<이름>.test.ts` 쌍으로 분리한다 (`generator.ts`, `fallback.ts`). `index.ts`에서 import해서 사용한다.
- 프로바이더 호출 함수는 `callAnthropic`, `callGoogle` 형태로 `(prompt, apiKey) => Promise<string>`을 반환한다. 새 프로바이더는 `Provider` 타입(`server/index.ts:57`), `ENV_KEYS`, `/api/config` 응답, `src/types/index.ts`, `src/App.tsx`의 `PROVIDER_CONFIG`를 함께 수정한다.
- 모든 응답에 `CORS_HEADERS`를 붙인다 (`Response.json(..., { headers: CORS_HEADERS })`). 새 응답을 추가할 때 누락하지 마라.

## Testing Strategy

```bash
bun run test server          # 서버 테스트만
```

- 테스트는 vitest이며 환경은 jsdom이다 (`vite.config.ts:17`). 서버 순수 함수 테스트에는 영향이 없다.
- `index.ts`는 import하는 순간 서버가 기동하므로 테스트에서 import하지 않는다. 테스트가 필요한 로직은 별도 모듈로 뽑는다.
- 테스트 이름은 한국어 문장으로 쓴다 (`server/generator.test.ts` 참고).

## Local Golden Rules

- **Asymmetry:** `callGoogleModel`만 `finishReason === 'MAX_TOKENS'`를 검사하고 한국어 에러를 던진다 (`server/index.ts:122-125`). `callAnthropic`은 `stop_reason`을 확인하지 않아 잘린 코드가 그대로 반환될 수 있다. Anthropic 경로를 수정할 때 이 차이를 인지한다.
- **Double Defense:** `withModelFallback`은 모든 에러를 삼키고 다음 모델을 시도한다 (`server/fallback.ts:12-19`). 4xx(잘못된 키)도 폴백 대상이 되어 마지막 에러만 노출된다. 에러 종류별 분기를 추가하려면 `fallback.test.ts`를 먼저 갱신한다.
- **Security Boundary:** `resolveApiKey`는 클라이언트 키를 서버 `.env` 키보다 우선한다 (`server/index.ts:65`). 키 값은 응답, 로그, 에러 메시지에 절대 포함하지 않는다. `console.log`에 요청 본문이나 URL을 찍지 마라.
- **Hard Constraint:** 에러 처리 `catch`는 상태 코드 문자열 포함 여부로 분기한다 (`server/index.ts:194,201`). 업스트림 에러를 `throw new Error(...)`로 만들 때 상태 코드를 메시지에 넣는다.
- **Test Boundary:** `stripCodeFences`는 한 줄에 `\`\`\``가 문장 끝에 붙은 경우만 닫는 펜스로 처리한다 (`server/generator.ts:230`, 정규식 `` ```$ ``). 이 정규식을 바꾸면 `server/generator.test.ts` 세 케이스를 모두 확인한다.
