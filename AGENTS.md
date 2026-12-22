# AGENTS.md

## Operational Commands

패키지 매니저와 런타임은 bun 고정. npm/yarn/pnpm 사용 금지 (`bun.lock` 기준).

```bash
bun install
bun run dev          # API(Bun, :3002) + Vite(:5173) 동시 실행
bun run test         # vitest run (src/** 와 server/** 테스트 모두)
bun run lint         # eslint .
bun run build        # tsc -b && vite build
```

- 변경 후 `bun run lint`, `bun run test`, `bun run build` 순서로 확인한다.
- `bun run build`의 타입 체크는 `src/`와 `vite.config.ts`만 대상이다 (`tsconfig.app.json:27`, `tsconfig.node.json:25`). `server/*.ts`는 타입 체크되지 않으므로 서버 수정 시 타입 오류를 직접 확인한다.
- `dist/`는 gitignore 대상이다. 빌드 확인 후 남기지 않는다.

## Golden Rules

### Immutable

- API 키 값을 클라이언트로 내려보내지 않는다. `/api/config`는 boolean만 반환한다 (`server/index.ts:149-153`). `ENV_KEYS`의 값을 응답에 포함하지 마라.
- `.env`는 gitignore 대상이다 (`.gitignore:32`). 커밋하거나 내용을 출력하지 않는다. 새 변수는 `.env.example`에만 추가한다.
- Google API 키는 요청 URL 쿼리에 들어간다 (`server/index.ts:99`). 이 URL을 로그나 에러 메시지에 넣지 마라. 에러에는 상태 코드만 담는다 (`server/index.ts:112`).
- 민감 파일은 에이전트가 읽거나 수정하지 않는다. 대상은 `.env`, `.env.local`, `.env.*.local`, `.env.development|production|test`, `*credential*`, `*secret*`, `*.pem`, `*.key`, `.npmrc`, `.netrc`, `.ssh/`, `.aws/`, `.claude/settings.local.json`이다. `.claude/settings.json`의 `permissions.deny`가 도구 수준에서 차단하지만, 셸 우회(`python`, `node` 등으로 파일 열기)는 막지 못하므로 규칙으로도 지킨다. `.env.example`은 값이 없는 템플릿이므로 예외다. 새 민감 파일 유형이 생기면 `permissions.deny`와 이 목록을 함께 갱신한다.
- 사용자가 입력한 API 키는 기본적으로 sessionStorage에만 두고, 사용자가 '새로고침해도 키 유지'를 켠 경우에만 localStorage에 평문으로 저장한다 (`src/hooks/useApiKeys.ts`). 이 정책을 바꾸지 마라. 생성된 컴포넌트가 같은 출처에서 실행되므로(`src/components/LivePreview.tsx`) 어느 저장소든 미리보기 코드가 읽을 수 있다는 점을 전제로, 키를 로그, 에러 메시지, 서버 응답, 외부 요청 URL에 넣지 않는다. 웹 저장소 읽기/쓰기는 `src/utils/storage.ts`를 통해서만 한다.

### Do's & Don'ts

- localStorage에서 읽은 값은 신뢰하지 않는다. 복원은 반드시 `src/utils/parsers.ts`의 파서를 거친다. 저장 키는 `STORAGE_KEYS`(`rcg:` 접두사)에서만 관리하고, 저장 형식을 바꾸면 파서가 이전 값을 거부해도 앱이 기본값으로 시작하는지 확인한다.

- 서버 에러 메시지에는 HTTP 상태 코드를 반드시 포함한다 (`Claude API error: ${status}`, `Gemini API error: ${status}`). 라우터가 `message.includes('503')`, `includes('429')`로 사용자용 문구를 매핑한다 (`server/index.ts:194-206`). 형식을 바꾸면 매핑이 조용히 깨진다.
- AI 응답 정규화 로직(코드펜스 제거, render 호출 주입)은 `server/generator.ts`의 순수 함수로 둔다. `Bun.serve` 부수효과가 있는 `server/index.ts`에는 테스트 가능한 로직을 추가하지 마라 (`server/generator.ts:1-2`).
- 프로바이더 기본값은 서버와 UI가 다르다. 서버는 `anthropic` (`server/index.ts:161`), UI 기본값은 `google` (`src/App.tsx:24`, 저장된 값이 없을 때). 클라이언트는 항상 `provider`를 명시해 보낸다 (`src/hooks/useComponentGenerator.ts:26`). 이 값을 생략하는 호출을 추가하지 마라.
- Google 폴백 모델 목록은 `GOOGLE_MODELS`에서만 관리한다 (`server/index.ts:5`). 우선순위 순서이므로 순서를 바꾸면 동작이 바뀐다.

### 프로젝트 고유 제약 (코드 근거)

- **Hard Constraint (react-live):** 미리보기는 `noInline` 모드다 (`src/components/LivePreview.tsx:14`). 생성 코드는 import가 없고 `render(<Component />)`로 끝나야 하며 TypeScript 문법이 없어야 한다. 이 규칙은 `SYSTEM_PROMPT`에 있다 (`server/index.ts:7-20`). 프롬프트의 해당 줄을 수정할 때 `ensureRenderCall` 동작과 함께 검토한다.
- **Double Defense (생성 코드 형식):** "render 호출 포함"과 "코드펜스 없음"은 프롬프트로 요구하고 (`server/index.ts:11,16`) 동시에 후처리로 보정한다 (`server/generator.ts:227-246`, 적용: `server/index.ts:188`). 한쪽만 제거하면 모델이 어긴 경우 빈 미리보기가 된다. 둘 다 유지한다.
- **Asymmetry (프로바이더 비대칭):** Google 경로에만 `MAX_TOKENS` 잘림 검사와 모델 폴백이 있다 (`server/index.ts:123-125,134-136`). Anthropic 경로에는 없다 (`server/index.ts:68-96`, `max_tokens: 4096`). 한 프로바이더의 에러 처리를 고치면 다른 쪽에 같은 문제가 있는지 확인한다.
- **Test Boundary:** 테스트는 순수 함수(`server/generator.test.ts`, `server/fallback.test.ts`)와 `PromptInput`에만 있다. `App.tsx`, `useComponentGenerator.ts`, `ComponentCard.tsx`, `server/index.ts`의 API 호출 함수에는 없다. 이 영역을 수정하면 회귀를 직접 확인하거나 테스트를 추가한다. 기존 `PromptInput` 테스트는 버튼 이름 '컴포넌트 생성', '생성 중...'과 단일 textbox에 의존하므로 문구를 바꾸면 테스트도 고친다 (`src/components/PromptInput.test.tsx`).
- **Hard Constraint (TS 설정):** `erasableSyntaxOnly`, `verbatimModuleSyntax`가 켜져 있다 (`tsconfig.app.json:14,23`). enum과 생성자 파라미터 프로퍼티를 쓰지 않고, 타입은 `import type`으로 가져온다.

## Evaluation

- 코드를 생성·수정하는 작업을 마치면 최종 보고 전에 `evaluator` 서브 에이전트(`.claude/agents/evaluator.md`)를 호출한다. 변경한 파일 목록과 작업 의도를 프롬프트에 담는다. 문서·설정만 바뀐 작업은 생략할 수 있다.
- `evaluator`는 읽기 전용이며 코드가 틀렸다고 가정하고 리뷰한다. `판정: 반려`가 나오면 지적을 검증해 타당한 것은 고치고, 타당하지 않다고 판단한 것은 이유를 보고에 남긴다.

## Project Context

프롬프트를 받아 AI가 React 컴포넌트 코드를 생성하고, 미리보기와 코드를 보여주는 도구.

Stack: React 19, TypeScript, Vite, Vitest, react-live, Bun(API 서버), Anthropic Claude, Google Gemini.

## Standards & References

- UI 스타일은 `src/App.css`의 CSS 변수와 `src/components/Window.tsx` 창 컴포넌트 기반이다 (레트로 데스크톱 테마). 새 패널은 `Window`로 감싼다. 둥근 모서리와 부드러운 그림자는 쓰지 않는다 (`border-radius: 0`, 하드 오프셋 그림자).
- 사용자에게 보이는 문구는 한국어, 문장형 어미는 해요체 또는 명사형으로 통일한다.
- 커밋: `feat|fix|refactor|chore: 한국어 요약`. 상세 절차는 `.claude/skills/commit/SKILL.md`.
- 서버 전용 규칙은 [server/AGENTS.md](./server/AGENTS.md).

## Maintenance Policy

이 파일의 규칙과 코드가 어긋나면 (예: 에러 매핑 방식 변경, 프로바이더 추가, 테스트 범위 확대) 작업 중에 발견한 즉시 AGENTS.md 업데이트를 제안한다. 근거 라인 번호는 코드 수정 후 어긋날 수 있으므로 인용된 파일·심볼을 기준으로 확인한다.
