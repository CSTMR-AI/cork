# Test a rule

A print shop gives the first card in each order away. Regular cards cost 250 cents. Pin down the boundary with examples. Then ask a question about a much larger set of quantities.

## Combine examples and laws

~~~crk
charge : Int -> Int
charge(n) = if n <= 1 then 0 else (n - 1) * 250

test "the first card is free" do
  expect charge(0) == 0
  expect charge(1) == 0
  expect charge(2) == 250
end

law "one more paid card costs 250 cents" for n: Int when n >= 1 do
  expect charge(n + 1) == charge(n) + 250
end
~~~

Change `n <= 1` to `n <= 2`. Run again. The last assertion fails and the law can find a quantity where two adjacent charges are equal. Restore the example and instead change the rate only for orders larger than three. The examples can still pass. The law gives you another way to catch the mistake.

## Read the result

| Status | What happened |
| --- | --- |
| Passed | The example’s assertions held |
| Exhaustive | The verifier enumerated the known finite input product |
| Sampled | The requested number of generated inputs passed |
| Incomplete | The verifier could not gather the required evidence |

A known product of up to 256 tuples can be enumerated. A CLI run defaults to 1,000 accepted cases per sampled law. `when` filters inputs. If too many are rejected, the draw budget can run out. Choose a useful input type or revise the condition before increasing the budget. The playground runs a smaller sample of 20.

## Choose the right run

Put the program in `Charges.crk` and run the commands in that directory. The guide assumes the [local command is available](getting-started.md#install-in-an-application).

~~~sh
cork check Charges.crk
cork verify Charges.crk --seed 7 --cases 100
cork verify Charges.crk --all --fresh
~~~

In a project, `cork verify --changed --cases 20` selects affected checks for quick feedback while editing. An unchanged check may be skipped. Use `cork verify --all --fresh` for a release. Integration checks require a separate `--integration` run and can reach real services.

## Reproduce a failure

When a law fails, the verifier tries to shrink the input and reports a counterexample. Save its replay token with the source. Use `cork replay TOKEN` on the same machine with the original paths and compiler. A reproduced failure still exits with status 1. Tokens can contain file paths and inputs, so inspect them before sharing.

Turn the small failing case into an example, fix the implementation and run the whole selection again. For another check on the tests, try `cork mutate Charges.crk --cases 20`. Read surviving mutations before assuming every survivor is a bug.

See [the verification reference](../lang/verify/README.md) for budgets, caching, selection and replay. For side effects, [test cleanup with a simulated clock](services.md).

## Require provider contracts

Run `cork verify --all --fresh --summary --json --strict-contracts` in CI to fail when a provider for a service with laws has no contract. Inspect `summary.groups.contract.uncovered` and the individual checks with origin `contract` and status `Not covered`. In a project, each verification root has its own checks under `results`. A missing contract counts once per root that reports it. Earlier summaries counted this warning under `other`.

By default this warning still permits exit 0. Strict mode returns 1 for an uncovered contract and marks the affected report unsuccessful. Run integration tests separately. Strict mode cannot establish that the laws cover every behaviour or that a live provider works.
