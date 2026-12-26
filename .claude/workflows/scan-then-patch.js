export const meta = {
  name: 'scan-then-patch',
  description: 'Scan, independently verify, patch in a worktree and have a fresh agent check each diff on the current subscription',
  whenToUse: 'A sweep where each fix is independent. args: { objective: string, files: string[], maxFindingsPerFile?: number }. Returns diffs per file (plus truncated findings); nothing is committed or pushed.',
  phases: [
    { title: 'Scan', detail: 'one read-only Haiku agent per file', model: 'haiku' },
    { title: 'Verify', detail: 'a fresh read-only agent tries to refute the finding' },
    { title: 'Patch', detail: 'one isolated worktree per patch attempt' },
    { title: 'Check', detail: 'an independent agent checks each diff' },
  ],
}

const FINDINGS = { type: 'object', required: ['findings'], properties: { findings: { type: 'array', items: {
  type: 'object', required: ['file', 'claim', 'evidence'],
  properties: { file: { type: 'string' }, line: { type: 'integer' }, claim: { type: 'string' }, evidence: { type: 'string' } } } } } }
const VERDICT = { type: 'object', required: ['refuted', 'reason'], properties: { refuted: { type: 'boolean' }, reason: { type: 'string' } } }
const PATCH = { type: 'object', required: ['diff'], properties: { diff: { type: 'string' }, tests: { type: 'string' } } }
const CHECK = { type: 'object', required: ['problems'], properties: { problems: { type: 'array', items: { type: 'string' } } } }
const objective = args && args.objective
const files = (args && args.files) || []
if (!objective || !files.length) throw new Error('scan-then-patch needs args { objective, files }')
const READ_ONLY = 'Do not dispatch peers. Read only: do not create, edit or delete repository files, and do not change git state.'
const MAX_ROUNDS = 3
// Bounded fan-out: at most this many findings per file go on to verify and
// patch; the rest are reported as truncated, never dropped silently.
const MAX_FINDINGS_PER_FILE = (args && args.maxFindingsPerFile) || 10

async function verify(f) {
  const task = `${READ_ONLY}\nYou did not write this finding. Try to refute it; default to refuted=true if unsure.\n${JSON.stringify(f)}`
  const v = await agent(task, { label: `verify ${f.file}`, phase: 'Verify', model: 'sonnet', schema: VERDICT }).catch(() => null)
  if (!v || typeof v.refuted !== 'boolean') return null
  return !v.refuted
}

async function patch(f, rejected, { escalated = false } = {}) {
  const task = `Do not dispatch peers. Fix only this verified finding. Run the tests you touch. Do not commit, push or change git config.\n${JSON.stringify(f)}${rejected ? `\nA previous attempt was rejected for: ${rejected.join('; ')}` : ''}`
  const p = await agent(task, { label: `patch ${f.file}`, phase: 'Patch', model: escalated ? 'fable' : 'sonnet', isolation: 'worktree', schema: PATCH })
  return p && p.diff ? { diff: p.diff, by: 'claude' } : null
}

async function check(f, p) {
  const task = `${READ_ONLY}\nCheck that this diff fixes the finding and breaks nothing. List every problem; an empty list means it is correct.\nFinding: ${JSON.stringify(f)}\nDiff:\n${p.diff}`
  return agent(task, { label: `check ${f.file}`, phase: 'Check', model: 'sonnet', schema: CHECK })
}

// Missing evidence cannot guide a rewrite. Keep the diff for the lead.
async function patchLoop(f) {
  let best = Infinity, stalled = 0, last
  for (let rounds = 1; ; rounds++) {
    const escalated = rounds > MAX_ROUNDS || stalled >= 2
    const p = await patch(f, last && last.problems, { escalated }).catch(() => null)
    if (!p) return {
      finding: f, diff: null, problems: [], ...last,
      error: 'patch returned no diff', escalate: true, rounds,
    }
    const c = await check(f, p).catch(() => null)
    if (!Array.isArray(c?.problems)) return { finding: f, rounds, ...p, problems: ['check failed'], escalate: true }
    last = { finding: f, rounds, ...p, problems: c.problems }
    if (!last.problems.length || escalated) return { ...last, escalate: !!last.problems.length }
    if (last.problems.length < best) { best = last.problems.length; stalled = 0 } else stalled++
  }
}

// Keep findings in one file serial and limit worktree creation across files.
async function scanFile(file) {
  const scan = await agent(`${READ_ONLY}\nObjective: ${objective}\nFile: ${file}\nReport every candidate in this file, quoting the evidence.`,
    { phase: 'Scan', label: `scan ${file}`, model: 'haiku', effort: 'low', schema: FINDINGS }).catch(() => null)
  if (!Array.isArray(scan?.findings)) return { file, results: [], truncated: [], error: 'scan missing', escalate: true }
  const results = []
  for (const finding of scan.findings.slice(0, MAX_FINDINGS_PER_FILE)) {
    const verified = await verify(finding)
    if (verified === null) results.push({ finding, error: 'verification missing', escalate: true })
    else if (verified) results.push(await patchLoop(finding))
  }
  return { file, results, truncated: scan.findings.slice(MAX_FINDINGS_PER_FILE) }
}

const perFile = []
for (let i = 0; i < files.length; i += 2) {
  perFile.push(...await parallel(files.slice(i, i + 2).map(file => () => scanFile(file))))
}
return perFile
