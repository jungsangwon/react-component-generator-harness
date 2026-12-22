// PostToolUse 훅: src/ 아래 코드 파일을 생성·수정했는데 같은 이름의 *.test.* 파일이 없으면 경고한다.
// 작업을 차단하지 않는다 (항상 exit 0). 경고는 사용자(systemMessage)와 Claude(additionalContext) 모두에게 전달한다.
import { existsSync, readdirSync } from 'node:fs'
import { basename, dirname, extname, relative, resolve } from 'node:path'

interface HookInput {
  cwd?: string
  tool_input?: { file_path?: string }
}

const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx'])

let input: HookInput
try {
  input = JSON.parse(await Bun.stdin.text())
} catch {
  process.exit(0)
}

const filePath = input.tool_input?.file_path
if (!filePath) process.exit(0)

const projectDir = resolve(process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd())
const absPath = resolve(projectDir, filePath)
const relPath = relative(projectDir, absPath).replaceAll('\\', '/')

if (!relPath.startsWith('src/')) process.exit(0)

const ext = extname(absPath)
const name = basename(absPath, ext)
if (!CODE_EXTENSIONS.has(ext)) process.exit(0)
if (name.endsWith('.d') || /\.(test|spec)$/.test(name)) process.exit(0)

const dir = dirname(absPath)
const hasTest = existsSync(dir) && readdirSync(dir).some((f) => f.startsWith(`${name}.test.`))
if (hasTest) process.exit(0)

const message = `테스트 누락: ${relPath}에 대응하는 ${name}.test.* 파일이 없어요.`
console.log(
  JSON.stringify({
    systemMessage: `⚠️ ${message}`,
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      additionalContext: `${message} 작업은 그대로 진행하되, 로직이 있다면 테스트 추가를 고려하세요 (.claude/rules/tdd.md).`,
    },
  }),
)
process.exit(0)
