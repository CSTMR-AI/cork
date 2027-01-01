# Cork glossary

Use this page to read a signature, interpret a verification report or follow the algebra in the [specification](../lang/SPEC.md). For a side-by-side example see [Cork for TypeScript developers](typescript.md).

## Data and functions

| Term | Meaning in Cork |
| --- | --- |
| Signature and equation | The signature declares inputs, output and effects. Each equation gives a pattern and a body. The first matching equation wins. |
| Product and sum | A product holds all its parts, like a pair or record. A sum has alternatives. A value of `Maybe(Int)` is either `None` or `Some` carrying an integer. |
| Constructor and pattern | A value constructor builds an alternative, such as `Some(3)`. A pattern such as `Some(x)` recognises that shape and binds the payload. Exhaustive patterns cover all inputs. |
| Opaque type | A type whose defining module hides its representation. `opaque type` prevents exporting the representation. A caller of `Date.create` can hold a valid date and use `Date.year`, but cannot construct a `Calendar` directly. |
| Type variable, type constructor and kind | In `List(a)`, `a` stands for an element type. `List` is a type constructor expecting one type, so its kind is Type → Type. `List(Int)` is a complete type of kind Type. |
| Polymorphic and higher-kinded | A polymorphic function works at multiple types. A higher-kinded parameter such as `f` in `Functor(f)` ranges over type constructors. `Result(_, Text)` leaves the success slot open. |
| Pure function | Has no service requirements or typed failures. Purity alone gives no termination guarantee. |
| Lambda and higher-order function | A lambda is an anonymous function such as `x -> x + 1`. A higher-order function accepts or returns a function. `map` takes a pure callback. |
| Identity, composition and pipe | Identity returns its input. Composition feeds one function's result to another. A pipe inserts a value as the first argument of the next call. |
| Tail call | A call whose result goes directly back to the caller. It can reuse the current language frame. See [execution limits](performance.md#reproduce-a-depth-failure). |

## Effects and resources

| Term | Meaning in Cork |
| --- | --- |
| Effect | A service requirement (`needs`) or a possible typed failure (`fails`). Omitting a clause declares an empty set for it. |
| Service and capability | A service names operations and can include laws. A requirement such as `needs Clock` tells callers which capability must be available. |
| Provider | An implementation of a service's methods. It can have its own dependencies and state. A simulated provider can record calls for a test. |
| Supply | The bindings from services to providers, as in `with Store = in_memory`. Providers in the same supply can depend on one another without cycles. A fresh entry creates fresh local provider state. |
| Block parameter | A `do` parameter accepts work whose effects the caller accounts for. The work uses the provider environment where it was written. It cannot be stored like an ordinary function. |
| Typed failure | A declared error raised by `fail`. `attempt` turns a locally catchable failure into `Err` and a success into `Ok`. A `Result` value itself is ordinary data. |
| Defect | An unexpected execution fault outside the typed failure set. For example, a throwing console sink can reject an application call with `CrkDefect`. `attempt` cannot recover it. |
| Cancellation and cleanup | Cancellation asks child work to stop. `ensure` runs cleanup on exit, including failure and cancellation. A deadline can expire before all cleanup finishes. |

See [effects and failures](effects.md) and [services and timeouts](services.md) for worked examples.

## Laws and evidence

| Term | Meaning in Cork |
| --- | --- |
| Test and claim | A `test` is a concrete scenario. Each `expect` checks a claim about a value or a failure. |
| Law | A property for all inputs in a stated domain. The verifier enumerates small finite domains or samples generated inputs. A `when` condition filters cases. A sampled pass leaves untested inputs. |
| Contract | A `contract` runs the laws declared by a service against a particular supply. Each generated case gets fresh bindings. Passing one provider's contract says nothing about an untested provider. |
| Generator and shrinking | A generator produces candidate inputs. After a failure the verifier tries smaller inputs to make the counterexample easier to explain. |
| Interface, implementation and evidence | An interface declares operations and can state laws. An implementation supplies operations for a type or type constructor. Evidence is the implementation information needed to resolve a constraint such as `given Eq(a)`. |
| Substitution | A choice of actual types for type variables, for example `Int` for `a` when checking a generic law. |
| Observe | Compares values through observations, which can include generated probes. Useful in laws when ordinary equality is unavailable. Agreement on probes cannot prove equality on every input. |

See [tests and laws](testing.md) and the [verification reference](../lang/verify/README.md) for outcomes, budgets and replay.

## Functional interfaces

Read `f` as a context such as `List` or `Maybe`. These names describe operations and the laws they should satisfy. For the precise parent constraints and equations see section 4 of the [specification](../lang/SPEC.md).

| Interface | How to read it |
| --- | --- |
| `Eq` and `Ord` | `equal` compares for equality. `lte` gives a compatible less-than-or-equal ordering. |
| `Semigroup` and `Monoid` | A semigroup combines two values with associative `concat`. A monoid also has an identity `empty()`. Concatenating an empty list leaves the other list unchanged. |
| `Functor` | `map` transforms the values inside a context. Mapping over `None` leaves `None`. |
| `Apply` and `Applicative` | `ap` applies a function in a context to a value in that context. Applicative adds `of` to put a plain value into the context, for example as a singleton list. |
| `Chain` | `chain` feeds a value to a function that already returns a context. Chaining a lookup after another optional lookup gives one layer of `Maybe`. |
| `Monad` | Combines Applicative and Chain with identity laws and adds no operation. Service dependencies are expressed separately in `needs`. |
| `Foldable` | `fold` combines elements into an accumulator starting with a seed, like summing prices from zero. |
| `Traversable` | `traverse` applies a callback returning another context and collects the results. Parsing a list of dates can give one `Maybe` containing the whole list, or `None` if a parse fails. |
| `Show` and `Json` | `show` renders a value for inspection. `encode` and `decode` use Cork's wire representation. See [external data](data.md) for other JSON formats. |
| `Generate` | Builds verification inputs from a seed and size. An opaque type can supply a generator that respects its invariants. |
