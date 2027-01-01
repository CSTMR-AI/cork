# Security and capabilities

Assume a caller can supply arbitrary data, including a well-formed order for someone else's account. Trust the compiler, the code you build, and the host and adapters you choose to run. Cork checks what a program can call through its declared interfaces. It cannot identify the caller or confine JavaScript to those interfaces.

For a suspected vulnerability, follow the [private reporting policy](../SECURITY.md#report-privately). Use invented data in a reproduction.

## Decide what to run

| Action | Trust boundary |
| --- | --- |
| Read or check a project | `cork check` performs static checks without initializing project adapters. The [editor and agent tools](tooling.md) can read project files. Give them only the folders they need. |
| Build, run or verify | These commands can execute JavaScript module initialization. Even a build that only checks for stale files can load adapters. Review imports and dependencies first. Integration tests can contact real services. |
| Try a playground example | The browser worker has a time limit and lacks the project filesystem and external adapters. It still consumes resources. Use trusted source. |
| Share evidence | Inspect diagnostics, verification reports, replay tokens and debug maps for private paths, values and source before sharing. |

Pin a trusted compiler revision or archive. Check [download integrity](../SECURITY.md#download-integrity). Isolate unfamiliar code from credentials and production services.

## Read the authority in a signature

A service in `needs` is a capability the caller must supply or pass on. For example, `needs Console` permits printing through that service. A local `with` can satisfy a requirement, so a caller may see a smaller set than an internal helper uses. A `fails` clause describes typed failures that can escape. Neither list tells you everything the JavaScript behind a provider can do.

Review the [provider](services.md) and its dependencies as well as the signature. Give a pricing callback only the access it needs. Keep authorization checks close to the operation, especially when work can wait between the check and the write. Check your compiler revision for the per-export service bounds described in [M4, PR #31](https://github.com/CSTMR-AI/cork/pull/31).

## Accept data through a checked boundary

1. For external JSON, [decode the original text](data.md). Use `Json.parse` and field decoders such as `Json.as_int`. Handle a missing field or wrong shape before doing work. A JavaScript number may have lost digits before it arrives.
2. For plain JS data, use the [generated wrappers and data helpers](../lang/compiler/README.md#construct-and-match-data-from-javascript). For example, `Line.tryFrom` returns a result for unknown input. Check domain rules such as a positive quantity separately.
3. Check the caller's permission for the specific resource. A correctly typed order ID says nothing about who owns that order.

The generated [`__crk` launcher](../lang/compiler/README.md#how-execution-works) is internal to the CLI and tests. It accepts trusted language values and bypasses wrapper validation. Never route untrusted calls to it. Expose a small set of named wrappers from your host. Code with access to the generated files can still reach internal exports.

Opaque records help steer Cork callers through a factory. Check the [known exceptions](guarantees.md#opaque-records) for your revision. [Issue #9](https://github.com/CSTMR-AI/cork/issues/9) reports a way to bypass the factory through error decoding. On `develop` at `fc34e15`, a consumer could declare an error carrying an opaque record and decode an error union to obtain that record. M4 rejects that declaration as of `79cd181`.

## Review adapters separately

A [foreign import](../lang/compiler/README.md#foreign-imports) can run module initialization while the compiler checks its named exports. Keep external work inside functions. A [host callback](javascript.md) supplied at startup avoids importing an adapter file but still has the authority of its JavaScript closure. Throws or rejections during a foreign call become `JsError` and malformed returns become `BadData`. Neither outcome undoes external work. Honour cancellation and settle the promise when work ends.

On `develop`, the checker limits direct access to an [owned table](tables.md) to its owner. Published views let other Cork modules read. Review the owner's exported write functions too. Host code holding the raw [database adapter](../lang/compiler/README.md#database-adapter) can call its methods directly. Restrict access in the host and backing store, and test the adapter's commit and rollback behaviour. A simulated store cannot establish those properties for a real deployment.

See [guarantees and limits](guarantees.md) for what the compiler and verifier establish, including [storage issues](guarantees.md#debugging-storage).
