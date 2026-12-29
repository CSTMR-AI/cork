# Language health and roadmap

How often did a check succeed? Did an application actually behave correctly? Keep both questions visible. This page describes how to interpret private reports. No live contribution data is published.

## Read the measurements

Run `cork feedback inbox report DIR --json` for the local dashboard. Use `cork feedback inbox compare DIR FROM_VERSION TO_VERSION` for descriptive changes in compilation success and diagnostic rates within matching complexity and cohort groups. A rate with no exposure is unknown. A missing group contributes no comparison. Versions can contain different builds. Pin compiler digests separately before drawing release conclusions.

| Signal | Interpretation |
| --- | --- |
| Linked projects | Distinct random IDs within one destination. Unlinked submissions supply no project count. |
| Affected compilations | Check and build attempts with a code. Editor views stay separate. |
| Next success | A later comparable command succeeded. That cannot prove which edit helped. |
| Uncovered | Inspect all groups, including other. Exit success can coexist with a warning. |
| Unclassified | Older verification runs lack detailed origins. Unknown coverage stays unknown. |
| Skipped | A zero count cannot show that integration tests were selected. |
| Duration bands | Tool events grouped below 100 ms, below 1 s, below 10 s and longer. Use matched trials for latency claims. |
| Positive feedback | Preserve successful patterns and investigate which conditions made them work. |

Do not sum overlapping signals, repeated verification roots or reviewed topics with their category totals. Count behaviour against an independent oracle. When order matters, assert forbidden calls as well as required ones. For a closed sequence, compare the complete list including identities. A subsequence can overlook an extra operation.

## Improvement cycles

Cycle 01 includes a synthetic regression for a host callback that collided with a built-in name, optional verification summaries and ordered [Trace checks](../lang/verify/README.md#test-consequential-effects). Check [release notes](../CHANGELOG.md) for what your build contains. Keep an existing pin until your own compatibility review passes.

## Roadmap

The current experiment covers private local intake, operator controls and a simulated approval path. A controlled partner study would come next, subject to permission. Public participation and a scheduled research service require a separate launch decision. Typed host contracts, boundary conversions and verification clarity are research questions. They carry no release commitment.

[How to participate locally](contribute.md) · [Review decisions](governance.md) · [Research methods](../lang/feedback/README.md)

## From signal to experiment

Each draft suggests a layer to investigate, a synthetic reproduction plan and an acceptance check. These are fixed recommendations. The system cannot infer that a compiler defect occurred or that a suggested remedy will work. For a timing report, for example, compare the order of local actions with a queued microtask and a delayed fake provider. For a successful pattern, preserve its independent behaviour check before changing the guidance.
