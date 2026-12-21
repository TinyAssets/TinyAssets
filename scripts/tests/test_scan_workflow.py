"""Exercise the real Claude workflow with local, deterministic agent replies."""
from pathlib import Path
import subprocess


def test_one_subscription_and_fresh_checks():
    workflow = Path(__file__).resolve().parents[2] / ".claude/workflows/scan-then-patch.js"
    subprocess.run(["node", "--input-type=module", "-", str(workflow)], input=r"""
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source = readFileSync(process.argv[2], 'utf8').replace('export const meta', 'const meta')
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor
const run = new AsyncFunction('args', 'agent', 'parallel', source)
const parallel = work => Promise.all(work.map(task => task()))
for (const kind of ['clean', 'refuted', 'block', 'missing', 'rejected', 'empty']) {
  const calls = []
  const agent = async (task, options) => {
    calls.push(options.phase)
    assert.doesNotMatch(task, /peer_agent|Run one Codex/)
    switch(options.phase) {
      case 'Scan': return {findings:[{file:'x', claim:'a', evidence:'e'}]}
      case 'Verify': return {refuted:kind === 'refuted'}
      case 'Patch':
        assert.equal(options.isolation, 'worktree')
        return {diff:kind === 'empty' ? '' : 'proof'}
      case 'Check':
        assert.match(task, /proof/)
        if (kind === 'rejected') throw new Error('no response')
        return kind === 'missing' ? null : {problems:kind === 'block' ? ['bad'] : []}
      default: assert.fail(options.phase)
    }
  }
  const [answer] = await run({files:['x'], objective:'read'}, agent, parallel)
  assert.deepEqual(calls.slice(0,2), ['Scan','Verify'])
  if (kind === 'refuted') {
    assert.equal(answer.results.length, 0)
    assert.equal(calls.length, 2)
    continue
  }
  assert.equal(answer.results[0].escalate, kind !== 'clean')
  if (kind !== 'empty') assert.equal(answer.results[0].diff,'proof')
  const attempts = calls.filter(c => c === 'Patch').length
  assert.equal(calls.filter(c => c === 'Check').length, kind === 'empty' ? 0 : attempts)
  assert.equal(attempts, kind === 'block' ? 4 : 1)
}
const args = {files:['a','b','c','d','e'], objective:'read', maxFindingsPerFile:1}
const sizes = []
const answers = await run(args, async (_, {phase}) => {
  if (phase === 'Scan') return {findings:[{},{}]}
  assert.equal(phase, 'Verify')
  return {refuted:true}
}, tasks => { sizes.push(tasks.length); return parallel(tasks) })
assert.deepEqual(sizes, [2,2,1])
assert.deepEqual(answers.map(a => a.file), args.files)
assert.ok(answers.every(a => a.truncated.length === 1))
await assert.rejects(run(args, async () => null, parallel), /scan missing/)
await assert.rejects(run(args, async (_, {phase}) => phase === 'Scan' ?
  {findings:[{}]} : null, parallel), /verification missing/)
""", check=True, text=True, timeout=15)
