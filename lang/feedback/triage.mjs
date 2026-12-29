// Fixed prompts keep unreviewed content out of automation. Recommendations
// are hypotheses for a maintainer, never automatically confirmed defects.
const playbooks={
  coverage:['tooling','Remove a synthetic obligation and inspect every origin, including uncovered warnings.',
    'Require the intended warning in text and structured output. Check exit status separately.'],
  selection:['tooling','Run a fixture with a deliberately failing integration both included and excluded.',
    'Distinguish excluded checks from unchanged skips and executed checks.'],
  forbidden:['docs','Inject a forbidden call between two required actions.',
    'Check exclusions as well as relative order and multiplicity.'],
  'extra-event':['docs','Mutate a closed trace by inserting an extra action.',
    'Compare the complete event list and reject every injected action.'],
  identity:['docs','Change only the identifier on an otherwise valid event.',
    'Assert payload identity as well as the operation name.'],
  timing:['tooling','Exercise a synchronous path with a queued microtask, then a delayed fake provider.',
    'Preserve event order, thrown values and rejected promises.'],
  unicode:['library','Probe supplementary characters, lone surrogates and scalar versus UTF-16 boundaries.',
    'State the indexing policy and compare well-formed outputs at each boundary.'],
  binding:['tooling','Omit one synthetic callback and probe the generated consumer contract.',
    'Detect the omission before effects and retain valid declarations.'],
  units:['diagnostics','Pass a fractional quantity to an integral parameter.',
    'Explain the required unit and reject accidental rounding.'],
  ordering:['diagnostics','Remove the ordering evidence for a nested synthetic value.',
    'Name the unsupported element and a valid repair.'],
  performance:['tooling','Alternate old and new builds on identical inputs with repeated warm-ups.',
    'Check correctness first and report sample count, spread and paired differences.'],
  diagnostic:['diagnostics','Reproduce the code and compare the suggested repair on equivalent tasks.',
    'Preserve diagnostic meaning and measure successful first repairs separately from behaviour.'],
  positive:['instructions','Identify the successful pattern on a fresh synthetic task.',
    'Keep an independent behaviour check and compare discoverability before changing guidance.']
}

export function investigation(signal,queue) {
  const tokens=signal.split('/')
  const key=tokens[0]==='diagnostic'?'diagnostic':signal==='verification/uncovered'?'coverage':tokens.at(-1)
  const [layer,reproduction,acceptance]=playbooks[key]??playbooks[queue]??[
    'instructions','Reproduce the observation on a pinned compiler with invented inputs.',
    'Compare the same independent behavioural tests and document rollback.']
  return {basis:'recommendation',layer,reproduction,acceptance,
    alternatives:'Retain the existing contract and try a smaller worked example first.',
    hypothesis:'Investigate '+signal+' on a controlled fixture before attributing cause.'}
}
