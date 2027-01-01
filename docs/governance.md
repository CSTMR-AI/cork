# Cork governance

The [architecture owner](https://github.com/CSTMR-AI/cork/blob/develop/ARCHITECTURE-OWNER.md) is the CSTMR-AI maintainer team. The repository records language choices in the [decision log](../lang/DECISIONS.md) and compatibility commitments in the [Stability Charter](stability.md).

## Ask a question

Search [GitHub Issues](https://github.com/CSTMR-AI/cork/issues) or [ask a question](https://github.com/CSTMR-AI/cork/issues/new?template=question.yml). Include your compiler version, what you tried and a small example using invented data. Follow the [code of conduct](../CODE_OF_CONDUCT.md). Report sensitive issues [privately](../SECURITY.md#report-privately).

## Propose a change

Discuss major syntax or compatibility changes in an issue first. Show a program that would change, the alternatives and how you would test the result. For a user-facing change, include a [compatibility assessment](stability.md#change-classes) with migration and rollback steps. A change that rejects working code, prevents host startup or changes runtime behaviour needs a [separate approved decision](stability.md#review-a-breaking-change).

[Open a pull request against `develop`](../CONTRIBUTING.md#branches) for ordinary contributions. The architecture rules call for one module per packet of work and tests first. If an acceptance criterion is wrong, stop and refer it to the architecture owner.

Review stops after at most three rounds per pull request. After round two, fix major findings and file minor ones for follow-up. If major findings remain after round three, stop and ask the architecture owner to reconsider the approach.
