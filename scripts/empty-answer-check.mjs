// Regression checks for the two failure modes seen in a live session:
//   1) a reply with thinking but no prose was recorded as a finished turn;
//   2) the PTC brief omitted the load-then-use rule and the revision contract,
//      so the model burned a dozen steps guessing tool shapes.
// Pure functions only: no server, no network, no browser.
import { emptyAnswerNotice } from '../lib/shim.js'
import { buildHarnessBrief } from '../lib/prompt-filter.js'

let failed = 0
const check = (name, ok, detail) => {
  if (ok) { console.log('ok   ' + name); return }
  failed += 1
  console.log('FAIL ' + name + (detail === undefined ? '' : ' -> ' + detail))
}

// --- 1) empty answer
const thinkingOnly = emptyAnswerNotice('', '用户要一个鹈鹕骑自行车的动画。先设计形象', 0)
check('thinking-only reply reports EMPTY_RESPONSE', typeof thinkingOnly === 'string' && thinkingOnly.includes('没有正文'))
check('nothing-at-all reply is also reported', typeof emptyAnswerNotice('', '', 0) === 'string')
check('blank-but-whitespace prose is reported', typeof emptyAnswerNotice('   \n  ', '思考', 0) === 'string')
check('a real answer passes through', emptyAnswerNotice('好的', '思考', 0) === undefined)
check('a tool call with no prose passes through', emptyAnswerNotice('', '思考', 1) === undefined)

// --- 2) brief contracts
const brief = buildHarnessBrief([{ name: 'run_code' }])
const must = [
  ['next program rule', '只对下一段程序生效'],
  ['is-not-a-function warning', 'is not a function'],
  ['create-only revision', 'expectedRevision: "absent"'],
  ['revision from stat', 'data.revision'],
  ['edit_file has no content field', '没有 content 字段'],
  ['partial is not an error', 'partial'],
  ['no template literals for file bodies', 'Expected unicode escape'],
  ['resident readers', 'ops_inspect_local_file'],
  ['undefined kills the program', 'program completion must be lossless JSON'],
  ['null is the safe empty field', '{ error: null }'],
  ['invalid-output already wrote the file', '文件已经写了'],
  ['conflict means overwrite, not retry absent', 'REVISION_CONFLICT']
]
for (const [name, needle] of must) check('brief mentions ' + name, brief.includes(needle))
check('brief stays inside the system cap', brief.length <= 6000, brief.length + ' chars')

// --- 3) non-PTC shape still works
const fenced = buildHarnessBrief([{ name: 'read_file' }, { name: 'write_file' }])
check('fenced brief asks for doubao-tool', fenced.includes('doubao-tool'))
check('fenced brief omits the PTC cheatsheet', !fenced.includes('expectedRevision'))

console.log(failed === 0 ? 'EMPTY_ANSWER_CHECK_OK' : 'EMPTY_ANSWER_CHECK_FAILED ' + failed)
process.exitCode = failed === 0 ? 0 : 1
