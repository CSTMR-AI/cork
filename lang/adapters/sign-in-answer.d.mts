export type Answer = { tag: 'Verified'; args: [string] } |
  { tag: 'Stale' | 'Forged' | 'NoSignature' | 'OtherIssuer' | 'OtherAudience' | 'OtherAlgorithm' | 'Unacceptable' | 'NoKeys'; args: [] }
