// The answers of the "host:sign_in" callback, shared by the adapter and the
// fake. It needs no dependency.
export const answer = (tag,...args) => ({tag,args})

// Every answer but Verified.
export const refusals = ['Stale','Forged','NoSignature','OtherIssuer','OtherAudience','OtherAlgorithm',
  'Unacceptable','NoKeys']

// The answer for a genuine token with this subject.
export const subjectAnswer = sub =>
  typeof sub === 'string' && sub.trim() && sub.isWellFormed() && Buffer.byteLength(sub) <= 1024 ?
    answer('Verified',sub) : answer('Unacceptable')
