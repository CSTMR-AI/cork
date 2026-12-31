# Cork design decisions

Decisions about Cork's purpose and direction. Decisions about language semantics stay in [the language decision record](../../lang/DECISIONS.md).

## D-F1. Cork exists to provide software factory as a service

| Field | Record |
| --- | --- |
| Date | 1 January 2027, 9:29am AEDT |
| Decided by | Daniel Groch, owner, as an executive decision |
| Decision | At launch, the Software Factory supports just one language: Cork. The purpose of Cork is to provide "software factory as a service". To make that feasible, the factory's target language is locked to Cork. A secondary benefit is adoption of Cork |
| Owner's words | "regarding the software factory repo i am making an executive decision" / "at launch, it will support just one language: cork" / "the purpose of cork is to provide \"software factory as a service\"" / "in the agent driven era of code generation, it will be the robust and reliable turnkey method to have your ai build applications for you, and maintain them, update them, extend them, etc" / "to make that feasible, we will lock target language to cork" / "and it will have a secondary benefit of helping with forced adoption of our language" |
| Where else recorded | `CSTMR-AI/software-factory`, `docs/plan/cork-only-launch.md`, decision D19 (branch `plan/cork-only-launch`) |
| Thesis | [THESIS.md](THESIS.md) opens with this purpose |

### Consequences for Cork

- The Cork compiler roadmap becomes the factory's launch critical path, in the architecture council's build order of 1 January 2027:
  1. Nested modules, table ownership and architecture diffs.
  2. Protected decision values and narrow capabilities, including money that carries its currency.
  3. Agent context and impact tools.
- The factory's application template (WP5.1 in `CSTMR-AI/software-factory`) becomes the Cork app template.
- The factory's architecture guarantees, which our TypeScript and Python apps check with an external CI ratchet, map to Cork compiler checks: ratchet counts become compile errors or architecture diffs.
- The proof programme in the thesis gains a factory-level test: a Medusa-style case-study application built, maintained, updated and extended by the factory end to end.

### Known gaps in the preview compiler (0.1.0-preview.2)

- No nested modules, table ownership or architecture diffs.
- Money has no currency in its type.
- Effects are declared services, not narrow capabilities.

### Not decided here

This decision is about the language of applications the Software Factory builds. It does not decide the language of the factory's own control plane, or of applications we run ourselves outside the factory.
