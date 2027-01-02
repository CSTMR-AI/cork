# Medusa refund reproduction

[Medusa issue 18437](https://github.com/medusajs/medusa/issues/18437): a refund
was interrupted after the payment provider succeeded. A later refund finished the
earlier one's bookkeeping and recorded it with the later refund's amount.
[PR 18438](https://github.com/medusajs/medusa/pull/18438) fixed it. This pins
that evidence before any Cork or TypeScript implementation is written.

| Revision | Commit |
| --- | --- |
| Before the fix (parent) | `8ee82063d51a0f8b2ec0fd613c5c66efee9ba699` |
| Fix | `6523cc491712582fed970b47116c0472a5a1d1fc` |

## Done when

- The refund workflow from each revision runs on the same workflow engine,
  steps and in-memory stores.
- A refund of 25 fails while the order records it. A refund of 10 follows.
  Before the fix the order records both as 10. After it, 25 and 10.
- The payment provider is asked for 25 and then 10 at both revisions.
- The workflow source at each revision matches its upstream Git blob.
- The upstream MIT notice is kept.
