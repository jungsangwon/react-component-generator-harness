---
name: create-pr
description: 현재 브랜치의 변경사항을 분석해 PR 본문을 작성하고 GitHub Pull Request를 생성한다. "PR 만들어줘", "풀리퀘스트 생성", "create pr", "open a pull request" 요청에 활성화한다. 머지, 리뷰 코멘트 처리, 커밋 작성에는 쓰지 않는다.
context: fork
allowed-tools: Read Glob Grep Bash
---

# create-pr

현재 브랜치를 base 브랜치 대비 분석해 PR을 생성한다. 서브에이전트(fork)에서 실행되므로 사용자에게 질문할 수 없다. 판단이 필요하면 안전한 쪽으로 처리하고, 결과 보고에 그 이유를 적는다. 최종 보고만 메인 컨텍스트로 돌아간다.

## 언어 규칙

PR 제목과 본문의 언어는 프로젝트로 결정한다.

| 프로젝트 | 언어 | 템플릿 |
| --- | --- | --- |
| `react-component-generator-harness` (현재 프로젝트) | 한국어 | `references/pr-template.ko.md` |
| 그 외 모든 프로젝트 | 영어 | `references/pr-template.en.md` |

판별 방법:

```bash
gh repo view --json name -q .name 2>/dev/null || basename "$(git remote get-url origin | sed 's/\.git$//')"
```

저장소 이름이 `react-component-generator-harness`이면 한국어, 아니면 영어를 쓴다. 저장소 이름을 알 수 없으면 영어를 쓴다. 코드 식별자, 파일 경로, 명령어는 번역하지 않는다.

## 절차

### 1. 상태 확인

```bash
git branch --show-current
git status --short
gh repo view --json defaultBranchRef -q .defaultBranchRef.name
```

- 현재 브랜치가 기본 브랜치(`main`/`master`)이면 **중단**하고 "기본 브랜치에서는 PR을 만들 수 없다. 작업 브랜치를 먼저 만들어야 한다"고 보고한다. 브랜치를 임의로 만들거나 기본 브랜치에 push하지 않는다.
- 커밋되지 않은 변경이 있으면 PR에 포함되지 않는다는 점을 보고에 적는다. 직접 커밋하지 않는다.
- 이미 같은 브랜치의 열린 PR이 있으면(`gh pr view --json url,state`) 새로 만들지 않고 그 URL을 보고한다.

### 2. 변경사항 분석

```bash
git fetch origin
git log --oneline origin/<base>..HEAD
git diff --stat origin/<base>...HEAD
git diff origin/<base>...HEAD
```

- 커밋 목록과 diff를 읽고 "무엇을, 왜" 바꿨는지 파악한다. 필요하면 Read, Grep으로 주변 코드를 확인한다.
- 변경 의도가 diff만으로 불명확하면 추측해서 쓰지 않고 확인된 사실만 적는다.
- 프로젝트에 `.github/pull_request_template.md`가 있으면 이 스킬의 템플릿 대신 그 파일의 구조를 따른다.

### 3. PR 본문 작성

- 언어 규칙에 맞는 템플릿을 Read로 읽고 항목을 채운다.
- 제목은 커밋 컨벤션과 같은 형식으로 쓴다: `feat|fix|refactor|chore: 요약` (70자 이내).
- 테스트 항목에는 **실제로 실행해서 확인한 것만** 체크한다. 실행하지 않았다면 체크하지 않고 그렇게 적는다.
- 프로젝트에 테스트 명령어가 정의되어 있으면(`AGENTS.md`, `package.json`) 실행해서 결과를 반영한다.
- 템플릿 마지막의 attribution 줄은 그대로 유지한다.

### 4. push 및 PR 생성

```bash
git push -u origin HEAD
gh pr create --base <base> --title "<제목>" --body "$(cat <<'BODY'
<본문>
BODY
)"
```

- 비밀 정보로 의심되는 파일(`.env`, 키 파일)이 diff에 있으면 push하지 않고 중단해 보고한다.
- `--force` push, PR 머지(`gh pr merge`), 기본 브랜치 push는 하지 않는다.
- push 또는 PR 생성이 실패하면 오류를 그대로 보고하고 우회하지 않는다.

### 5. 보고

메인 컨텍스트에 다음을 간결하게 돌려준다.

- PR URL
- 제목과 base 브랜치
- 포함된 커밋 수
- 실행한 검증 결과와 실행하지 못한 항목
- 중단했거나 사용자 확인이 필요한 사항
