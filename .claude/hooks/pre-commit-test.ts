// PreToolUse 훅: git commit 직전에 전체 테스트를 실행한다.
// 테스트가 하나라도 실패하면 exit 2로 도구 호출을 차단하고 실패 내용을 Claude에게 전달한다.

interface HookInput {
  cwd?: string
  tool_input?: { command?: string }
}

const COMMIT_PATTERN = /\bgit\b[^;&|\n]*\bcommit\b/
const MAX_OUTPUT_CHARS = 4000

let input: HookInput
try {
  input = JSON.parse(await Bun.stdin.text())
} catch {
  process.exit(0) // 입력을 해석할 수 없으면 커밋 여부를 알 수 없으므로 통과시킨다
}

const command = input.tool_input?.command ?? ''
if (!COMMIT_PATTERN.test(command)) process.exit(0)

const cwd = process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd()
console.error('[pre-commit-test] 커밋 전 테스트를 실행해요: bun run test')

const result = Bun.spawnSync(['bun', 'run', 'test'], { cwd, stdout: 'pipe', stderr: 'pipe' })
if (result.exitCode === 0) process.exit(0)

const output = `${result.stdout.toString()}\n${result.stderr.toString()}`.trim()
const tail = output.length > MAX_OUTPUT_CHARS ? `...${output.slice(-MAX_OUTPUT_CHARS)}` : output
console.error(
  `테스트가 실패해서 커밋을 차단했어요 (exit ${result.exitCode}). 테스트를 고친 뒤 다시 커밋하세요.\n\n${tail}`,
)
process.exit(2)
