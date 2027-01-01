# Architecture ownership and baseline

Architecture owner: CSTMR-AI maintainers.

## Pinned baseline

- Baseline: 0.1.0-preview.3 (`223fb7614328e1ce99e6d8a29f020f234e606652`).
- Parked: preview.4 (`2c3b68b`) is parked and is not the compiler baseline.
- Machine-readable record: [conformance/baseline.json](conformance/baseline.json).

## Method rules

- One module per packet.
- Tests before code.
- Never change the plan or done-when criteria to make tests pass. Stop and escalate to the architecture owner if a criterion is wrong.

## Milestones

- M3 is the early to-do proof app that exercises the M1 nested-module and M2 owned-table guarantees together.

## Review stop rule

- At most 3 review rounds per PR.
- After round 2, fix major findings only and file minor findings as follow-up issues.
- If major findings remain after round 3, stop and escalate to the architecture owner to change approach.

## npm scope

The package is `@cstmr-ai/cork`, published under the `next` tag. Publishing is
pending npm organisation and token setup.
