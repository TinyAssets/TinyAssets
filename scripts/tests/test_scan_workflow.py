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
for (const mode of ['empty','rejected']) {
  let attempts = 0
  const [file] = await run({files:['x'], objective:'read'}, async (_, {phase}) => {
    if (phase === 'Scan') return {findings:[{file:'x'}]}
    if (phase === 'Verify') return {refuted:false}
    if (phase === 'Patch') {
      if (++attempts < 4) return {diff:'attempt '+attempts}
      if (mode === 'rejected') throw new Error('no response')
      return null
    }
    return {problems:['unsafe '+attempts]}
  }, parallel)
  const [last] = file.results
  assert.equal(last.diff,'attempt 3')
  assert.deepEqual(last.problems,['unsafe 3'])
  assert.ok(last.escalate && last.error)
}
for (const failure of ['Scan', 'Verify', 'Patch', 'missing']) {
  const mixed = await run({...args, maxFindingsPerFile:2}, async (task, {phase,label}) => {
    if (label.endsWith(' b') && phase === 'Scan') return null
    if (label.endsWith(' c') && failure === 'missing' && phase === 'Verify' && task.includes('second')) return null
    if (label.endsWith(' c') && phase === failure && (phase === 'Scan' || task.includes('second'))) {
      throw new Error('no reply')
    }
    if (phase === 'Scan') return {findings:[{file:label.slice(-1)}, {file:label.slice(-1),claim:'second'}]}
    if (phase === 'Verify') return {refuted:false}
    if (phase === 'Patch') return {diff:'saved'}
    if (phase === 'Check') return null
  }, parallel)
  assert.deepEqual(mixed.map(a => a.file), args.files)
  for (const index of [0,3,4]) assert.equal(mixed[index].results[0].diff,'saved')
  assert.ok(mixed[1].escalate)
  if (failure === 'Scan') assert.ok(mixed[2].escalate)
  else {
    assert.equal(mixed[2].results[0].diff,'saved')
    assert.ok(mixed[2].results[1].escalate)
  }
}
""", check=True, text=True, timeout=15)
