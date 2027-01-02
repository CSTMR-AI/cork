# A–Z index

Look up operations by the name after the dot and commands by the name after `cork`. For example, find `Text.words` under W and `cork check` under C.

[Symbols](#symbols) · [A](#a) · [B](#b) · [C](#c) · [D](#d) · [E](#e) · [F](#f) · [G](#g) · [H](#h) · [I](#i) · [J](#j) · [K](#k) · [L](#l) · [M](#m) · [N](#n) · [O](#o) · [P](#p) · [Q](#q) · [R](#r) · [S](#s) · [T](#t) · [U](#u) · [V](#v) · [W](#w) · [Y](#y) · [Z](#z)

Generated from the library reference, command help, parser, lexer and diagnostic cases. Run `node site/az.mjs` to refresh this page.

## Symbols

- [`!=`](syntax.md#operator-precedence) · Operator
- [`%`](syntax.md#operator-precedence) · Operator
- [`()`](syntax.md#operator-precedence) · Operator
- [`*`](syntax.md#operator-precedence) · Operator
- [`+`](syntax.md#operator-precedence) · Operator
- [`-`](syntax.md#operator-precedence) · Operator
- [`.`](syntax.md#operator-precedence) · Operator
- [`/`](syntax.md#operator-precedence) · Operator
- [`//`](syntax.md#operator-precedence) · Operator
- [`<`](syntax.md#operator-precedence) · Operator
- [`<=`](syntax.md#operator-precedence) · Operator
- [`<>`](syntax.md#operator-precedence) · Operator
- [`==`](syntax.md#operator-precedence) · Operator
- [`>`](syntax.md#operator-precedence) · Operator
- [`>=`](syntax.md#operator-precedence) · Operator
- [`|>`](syntax.md#operator-precedence) · Operator

## A

- [`Prelude.abs`](../lang/examples/reference/PreludeExamples.crk#L264) · Get the absolute value of an integer.
- [`Money.add`](../lang/examples/reference/MoneyExamples.crk#L20) · Add two amounts in the same currency.
- [`Date.add_days`](../lang/examples/reference/DateExamples.crk#L70) · Shift by a signed number of calendar days, returning None on overflow.
- [`Date.add_months`](../lang/examples/reference/DateExamples.crk#L83) · Shift by calendar months and clamp a missing day to the last day of the target month.
- [`Prelude.all`](../lang/examples/reference/PreludeExamples.crk#L111) · Require every value to satisfy a predicate. An empty collection gives true.
- [`AMBIGUOUS_RECORD`](diagnostics.md#ambiguous_record) · Diagnostic. The fields alone do not identify one record type.
- [`AMBIGUOUS_TYPE`](diagnostics.md#ambiguous_type) · Diagnostic. The checker cannot infer a concrete type here.
- [`Money.amount`](../lang/examples/reference/MoneyExamples.crk#L15) · Read signed minor units as an integer.
- [`and`](syntax.md#operator-precedence) · Operator
- [`and`](syntax.md#reserved-words) · Reserved word
- [`Prelude.any`](../lang/examples/reference/PreludeExamples.crk#L116) · Check whether at least one value satisfies a predicate.
- [`Prelude.ap`](../lang/examples/reference/PreludeExamples.crk#L30) · Apply functions inside an Apply container to values in the same kind of container.
- [`Prelude.append`](../lang/examples/reference/PreludeExamples.crk#L191) · Add an item to the end of a list.
- [`Url.append_query`](../lang/examples/reference/UrlExamples.crk#L30) · Add query parameters to an existing URL while keeping its fragment at the end.
- [`cork arch`](../lang/project/help.mjs#L53) · Compare architecture snapshots.
- [`ARGUMENT_LABEL`](diagnostics.md#argument_label) · Diagnostic. An argument label differs from the declaration.
- [`Json.as_array`](../lang/examples/reference/JsonExamples.crk#L59) · Read JSON array elements in source order.
- [`Json.as_bool`](../lang/examples/reference/JsonExamples.crk#L54) · Read a JSON boolean. Text such as "false" fails the type check.
- [`Json.as_decimal`](../lang/examples/reference/JsonExamples.crk#L75) · Read exact JSON decimals with at most six fractional places and no exponent.
- [`Json.as_float`](../lang/examples/reference/JsonExamples.crk#L80) · Read a finite binary float from a JSON number, including exponent notation.
- [`Json.as_int`](../lang/examples/reference/JsonExamples.crk#L70) · Read an exact JSON integer, including a large ID of any precision. Exponents and fractional forms are rejected.
- [`Json.as_object`](../lang/examples/reference/JsonExamples.crk#L64) · Read ordered object entries, preserving duplicate JSON fields.
- [`Json.as_text`](../lang/examples/reference/JsonExamples.crk#L49) · Read a JSON string without coercing numbers or null.
- [`Prelude.at`](../lang/examples/reference/PreludeExamples.crk#L166) · Read a list element by zero-based index. Negative and out-of-range positions give None.
- [`Text.at`](../lang/examples/reference/TextExamples.crk#L30) · Read one character at a zero-based scalar index. Invalid indices give None.
- [`Date.at_utc`](../lang/examples/reference/DateExamples.crk#L55) · Convert a Unix timestamp in milliseconds to its UTC date, including before 1970.
- [`attempt`](syntax.md#reserved-words) · Reserved word
- [`attempts`](syntax.md#reserved-words) · Reserved word

## B

- [`BLOCK_ESCAPE`](diagnostics.md#block_escape) · Diagnostic. A caller block would escape its scope or run in a forbidden context.
- [`cork build`](../lang/project/help.mjs#L103) · Compile ES modules and TypeScript declarations.

## C

- [`CALL_ARITY`](diagnostics.md#call_arity) · Diagnostic. The target cannot be called with this many arguments.
- [`CAPABILITY_EXCEEDED`](diagnostics.md#capability_exceeded) · Diagnostic. An export requires a service outside its declared bound.
- [`Text.capitalise`](../lang/examples/reference/TextExamples.crk#L147) · Change case by making the first scalar uppercase and the rest lowercase.
- [`cork card`](../lang/project/help.mjs#L63) · Describe public module boundaries and declared checks.
- [`CATCHALL_WARNING`](diagnostics.md#catchall_warning) · Diagnostic. Five modules import Shared. Project check warns at five importers for Shared, Common, Core or Utils and eight for other names. Look in `warnings`. Exit status stays zero.
- [`Number.ceil`](../lang/examples/reference/NumberExamples.crk#L35) · Round a finite float up toward positive infinity. Nonfinite values give None.
- [`Prelude.chain`](../lang/examples/reference/PreludeExamples.crk#L41) · Flat-map a container using a function that returns another container of the same kind.
- [`Text.chars`](../lang/examples/reference/TextExamples.crk#L35) · Split text into Unicode scalars. A combining mark occupies its own slot.
- [`cork check`](../lang/project/help.mjs#L79) · Validate types, effects and imports.
- [`List.chunks`](../lang/examples/reference/ListExamples.crk#L50) · Split a list into batches of at most size items. A nonpositive size gives an empty list.
- [`Prelude.clamp`](../lang/examples/reference/PreludeExamples.crk#L259) · Limit a value to an inclusive lower and upper bound.
- [`cleanup`](syntax.md#reserved-words) · Reserved word
- [`Prelude.Clock.hold`](../lang/examples/reference/PreludeExamples.crk#L464) · Wait through cancellation until the duration ends, modelling a slow response.
- [`Prelude.Clock.now`](../lang/examples/reference/PreludeExamples.crk#L470) · Read the clock in milliseconds. Each ordinary test starts at simulated time zero.
- [`Prelude.Clock.wait`](../lang/examples/reference/PreludeExamples.crk#L458) · Wait for a duration, cooperating with cancellation. Ordinary tests advance simulated time.
- [`Text.code`](../lang/examples/reference/TextExamples.crk#L152) · Read the Unicode code point of a single scalar. Multiple characters give None.
- [`List.collect`](../lang/examples/reference/ListExamples.crk#L115) · Turn a list of optional items into one optional list. Any None gives None.
- [`COMMAND_ERROR`](diagnostics.md#command_error) · Diagnostic. A command failed without a more specific diagnostic. Here the manifest version is unsupported.
- [`Prelude.concat`](../lang/examples/reference/PreludeExamples.crk#L14) · Combine two values with the Semigroup operation, also written <>.
- [`Prelude.concurrent`](../lang/examples/reference/PreludeExamples.crk#L237) · Run blocks concurrently, joining all children and returning results in input order.
- [`Prelude.concurrent_limit`](../lang/examples/reference/PreludeExamples.crk#L243) · Bound concurrent work with a positive limit and keep results in input order.
- [`Prelude.Console.print`](../lang/examples/reference/PreludeExamples.crk#L452) · Print a line. Ordinary tests record lines for snapshot(Console).
- [`Dict.contains`](../lang/examples/reference/DictExamples.crk#L37) · Test for membership by key, independent of the value.
- [`Prelude.contains`](../lang/examples/reference/PreludeExamples.crk#L126) · Test for a value in a foldable container using equality.
- [`Set.contains`](../lang/examples/reference/SetExamples.crk#L36) · Check set membership.
- [`Text.contains`](../lang/examples/reference/TextExamples.crk#L85) · Check for a literal substring anywhere in the text.
- [`cork context`](../lang/project/help.mjs#L67) · Get focused source, types, callers, checks and edit paths.
- [`contract`](syntax.md#reserved-words) · Reserved word
- [`Money.convert`](../lang/examples/reference/MoneyExamples.crk#L54) · Exchange minor units at a rational rate with ties to even.
- [`Prelude.count`](../lang/examples/reference/PreludeExamples.crk#L121) · Count the values that pass a predicate.
- [`Date.create`](../lang/examples/reference/DateExamples.crk#L30) · Build a validated calendar date from year, month and day. Years range from 1 to 9999.
- [`Text.cut`](../lang/examples/reference/TextExamples.crk#L75) · Split once at the first literal delimiter. An empty or absent delimiter gives None.

## D

- [`Date.day`](../lang/examples/reference/DateExamples.crk#L15) · Read the day of the month, starting at 1.
- [`Date.days_in_month`](../lang/examples/reference/DateExamples.crk#L25) · Count the days in a valid year and month. Invalid inputs give None.
- [`Json.decimal`](../lang/examples/reference/JsonExamples.crk#L90) · Create a JSON number with six decimal places.
- [`Prelude.decimal_div`](../lang/examples/reference/PreludeExamples.crk#L294) · Divide exact decimals with six fractional places and ties to even. Zero divisors give None.
- [`Prelude.decimal_floor`](../lang/examples/reference/PreludeExamples.crk#L304) · Round a decimal down toward negative infinity.
- [`Number.decimal_round`](../lang/examples/reference/NumberExamples.crk#L60) · Round a Decimal to the nearest integer with ties to even.
- [`Prelude.decode`](../lang/examples/reference/PreludeExamples.crk#L66) · Read the typed Cork JSON representation into a known type. Invalid data gives None.
- [`Url.decode`](../lang/examples/reference/UrlExamples.crk#L10) · Decode a percent-escaped URL component. Invalid UTF-8 or malformed escapes give None.
- [`Json.decode_at`](../lang/examples/reference/JsonExamples.crk#L21) · Decode a nested JSON value. Prefix the reader's Missing and Expected errors with the path and pass Invalid through unchanged.
- [`HttpServer.decode_body`](../lang/examples/reference/HttpServerExamples.crk#L7) · Decode the JSON body of an incoming HTTP request with your own decoder.
- [`Prelude.decode_component`](../lang/examples/reference/PreludeExamples.crk#L415) · Decode one URL component. Invalid percent escapes give None.
- [`Prelude.default_to`](../lang/examples/reference/PreludeExamples.crk#L319) · Unwrap Some or return the supplied default for None. Both arguments evaluate eagerly.
- [`Date.difference`](../lang/examples/reference/DateExamples.crk#L76) · Count days between dates by subtracting the second date from the first.
- [`Set.difference`](../lang/examples/reference/SetExamples.crk#L61) · Remove all members of the second set from the first.
- [`Text.digit`](../lang/examples/reference/TextExamples.crk#L137) · Check for exactly one ASCII digit from 0 to 9.
- [`Text.digits`](../lang/examples/reference/TextExamples.crk#L142) · Extract all ASCII digits in order, preserving leading zeroes.
- [`Prelude.div`](../lang/examples/reference/PreludeExamples.crk#L269) · Divide two integers and round down. Division by zero gives None.
- [`DIVISOR`](diagnostics.md#divisor) · Diagnostic. Integer // and % require a nonzero literal divisor.
- [`do`](syntax.md#reserved-words) · Reserved word
- [`cork doctor`](../lang/project/help.mjs#L41) · Check project paths, compiler and output inventory.
- [`Prelude.drop`](../lang/examples/reference/PreludeExamples.crk#L176) · Skip up to n list elements. Nonpositive counts keep the entire list.
- [`Text.drop`](../lang/examples/reference/TextExamples.crk#L25) · Skip the first n Unicode scalars. Negative counts keep the entire string.
- [`List.drop_while`](../lang/examples/reference/ListExamples.crk#L65) · Skip matching elements up to the first failure.

## E

- [`Prelude.each`](../lang/examples/reference/PreludeExamples.crk#L231) · Run an effectful block sequentially and collect its results in input order.
- [`cork edit`](../lang/project/help.mjs#L86) · Preview a revision-checked patch against dependent code.
- [`else`](syntax.md#reserved-words) · Reserved word
- [`Dict.empty`](../lang/examples/reference/DictExamples.crk#L5) · Create an empty immutable dictionary. Use an annotation when the key and value types are unknown.
- [`Prelude.empty`](../lang/examples/reference/PreludeExamples.crk#L19) · Get the Monoid identity for a known type, such as empty text or a list.
- [`Set.empty`](../lang/examples/reference/SetExamples.crk#L5) · Create an empty immutable set. Use an annotation if the element type is unknown.
- [`Csv.encode`](../lang/examples/reference/CsvExamples.crk#L15) · Write rows as CSV with CRLF between records. Supply a header row if needed.
- [`Prelude.encode`](../lang/examples/reference/PreludeExamples.crk#L61) · Serialize a typed Cork value to JSON text. Exact integers become decimal strings.
- [`Url.encode`](../lang/examples/reference/UrlExamples.crk#L5) · Percent-encode the UTF-8 bytes of one URL component, including slash and space.
- [`Prelude.encode_component`](../lang/examples/reference/PreludeExamples.crk#L410) · Percent-escape a single URL component as UTF-8.
- [`end`](syntax.md#reserved-words) · Reserved word
- [`Date.end_of_month`](../lang/examples/reference/DateExamples.crk#L89) · Get the last date in the same calendar month.
- [`Text.ends_with`](../lang/examples/reference/TextExamples.crk#L95) · Check for a literal suffix.
- [`ensure`](syntax.md#reserved-words) · Reserved word
- [`Dict.entries`](../lang/examples/reference/DictExamples.crk#L66) · List dictionary bindings as pairs in ascending key order.
- [`Date.epoch_days`](../lang/examples/reference/DateExamples.crk#L45) · Count signed days since the Unix epoch on 1970-01-01.
- [`Prelude.equal`](../lang/examples/reference/PreludeExamples.crk#L4) · Check equality using the Eq implementation for the type. The == operator uses this interface.
- [`error`](syntax.md#reserved-words) · Reserved word
- [`Csv.escape`](../lang/examples/reference/CsvExamples.crk#L10) · Quote one CSV field when necessary and double embedded quotes.
- [`Trace.exactly_once`](../lang/examples/reference/TraceExamples.crk#L15) · Check a required write occurs exactly once, including across retries.
- [`cork examples`](../lang/project/help.mjs#L45) · Find numbered samples by word or title.
- [`Trace.excludes`](../lang/examples/reference/TraceExamples.crk#L10) · Forbid calls in a recorded effect trace, including after cancellation.
- [`expect`](syntax.md#reserved-words) · Reserved word
- [`cork explore`](../lang/project/help.mjs#L61) · Map imports, exports, services and declared checks.
- [`export`](syntax.md#reserved-words) · Reserved word

## F

- [`fail`](syntax.md#reserved-words) · Reserved word
- [`fails`](syntax.md#reserved-words) · Reserved word
- [`Maybe.fallback`](../lang/examples/reference/MaybeExamples.crk#L15) · Unwrap an optional value. Compute the default only when the value is missing.
- [`false`](syntax.md#reserved-words) · Reserved word
- [`cork feedback`](../lang/project/help.mjs#L28) · Collect and review local development evidence.
- [`Json.field`](../lang/examples/reference/JsonExamples.crk#L10) · Look up an object key. The last duplicate wins and a missing key differs from null.
- [`Dict.filter`](../lang/examples/reference/DictExamples.crk#L88) · Keep bindings for which the key and value pass a test.
- [`Maybe.filter`](../lang/examples/reference/MaybeExamples.crk#L20) · Keep a present value if the predicate succeeds, otherwise return None.
- [`Prelude.filter`](../lang/examples/reference/PreludeExamples.crk#L206) · Keep the items for which the predicate returns true.
- [`Set.filter`](../lang/examples/reference/SetExamples.crk#L76) · Keep set members that satisfy a predicate.
- [`Text.filter_chars`](../lang/examples/reference/TextExamples.crk#L45) · Keep only characters that pass a predicate.
- [`List.filter_map`](../lang/examples/reference/ListExamples.crk#L70) · Map items to optional values and drop every None.
- [`Prelude.find`](../lang/examples/reference/PreludeExamples.crk#L106) · Get the first item satisfying a predicate, or None if absent.
- [`cork find`](../lang/project/help.mjs#L47) · Search library operations by task and get runnable tests.
- [`List.find_index`](../lang/examples/reference/ListExamples.crk#L55) · Find the zero-based index of the first matching item.
- [`Prelude.first`](../lang/examples/reference/PreludeExamples.crk#L156) · Get the head of a list if present.
- [`Maybe.flatten`](../lang/examples/reference/MaybeExamples.crk#L35) · Remove one layer of nested optional values.
- [`Prelude.flatten`](../lang/examples/reference/PreludeExamples.crk#L196) · Concatenate a list of lists, removing one layer of nesting.
- [`Result.flatten`](../lang/examples/reference/ResultExamples.crk#L47) · Remove a layer of nested Results sharing the same error type.
- [`Prelude.floor`](../lang/examples/reference/PreludeExamples.crk#L284) · Round a finite float down toward negative infinity. Nonfinite values give None.
- [`Prelude.fold`](../lang/examples/reference/PreludeExamples.crk#L46) · Reduce a foldable value from a seed. The callback takes the accumulator first.
- [`for`](syntax.md#reserved-words) · Reserved word
- [`foreign`](syntax.md#reserved-words) · Reserved word
- [`cork format`](../lang/project/help.mjs#L91) · Print, check or apply canonical formatting.
- [`Prelude.format_decimal`](../lang/examples/reference/PreludeExamples.crk#L314) · Format a decimal amount such as money with zero to six places, rounding ties to even.
- [`Dict.frequencies`](../lang/examples/reference/DictExamples.crk#L106) · Count occurrences of each distinct item to build a frequency table.
- [`Number.from_cents`](../lang/examples/reference/NumberExamples.crk#L65) · Convert integer cents to an exact decimal currency amount.
- [`Date.from_epoch_days`](../lang/examples/reference/DateExamples.crk#L50) · Turn a signed Unix day number into a date if it lies in the supported range.
- [`Json.from_json`](../lang/examples/reference/JsonExamples.crk#L112) · Decode a parsed JSON value with the decoder of the expected type.
- [`Dict.from_list`](../lang/examples/reference/DictExamples.crk#L60) · Build a dictionary from key-value pairs. The last duplicate wins.
- [`Set.from_list`](../lang/examples/reference/SetExamples.crk#L16) · Build an ordered set from a list, removing duplicates.

## G

- [`Number.gcd`](../lang/examples/reference/NumberExamples.crk#L20) · Find the nonnegative greatest common divisor.
- [`Prelude.generate`](../lang/examples/reference/PreludeExamples.crk#L72) · Generate a deterministic test value of a known type from seed and size.
- [`Dict.get`](../lang/examples/reference/DictExamples.crk#L27) · Look up a key. Missing keys give None and stored zeroes remain present.
- [`Json.get`](../lang/examples/reference/JsonExamples.crk#L30) · Follow a path of object keys and array indices in JSON data.
- [`Dict.get_or`](../lang/examples/reference/DictExamples.crk#L32) · Look up a value and supply an eager default for a missing key.
- [`given`](syntax.md#reserved-words) · Reserved word
- [`Dict.group_by`](../lang/examples/reference/DictExamples.crk#L100) · Group list items by key, preserving their original order within each group.

## H

- [`cork help`](../lang/project/help.mjs#L27) · Discover commands and flags.
- [`cork hole`](../lang/project/help.mjs#L75) · Explain an unfilled expression and suggest values.
- [`HttpClient.Http.send`](../lang/examples/reference/HttpClientExamples.crk#L22) · Call an HTTP service through a provider. This one stands in for the network in a test.

## I

- [`if`](syntax.md#reserved-words) · Reserved word
- [`implement`](syntax.md#reserved-words) · Reserved word
- [`import`](syntax.md#reserved-words) · Reserved word
- [`IMPURE_CALLBACK`](diagnostics.md#impure_callback) · Diagnostic. An ordinary callback would need a service or raise a typed failure.
- [`Trace.in_order`](../lang/examples/reference/TraceExamples.crk#L5) · Check provider snapshot events for required operations in order, allowing intervening calls.
- [`Json.index`](../lang/examples/reference/JsonExamples.crk#L16) · Select a JSON array item by zero-based index. A missing index reports its path.
- [`Text.index_of`](../lang/examples/reference/TextExamples.crk#L100) · Find the first scalar offset of a substring, or None if absent.
- [`List.indexed`](../lang/examples/reference/ListExamples.crk#L15) · Pair each item with a zero-based index.
- [`List.indexed_map`](../lang/examples/reference/ListExamples.crk#L20) · Transform each element using its index and value.
- [`cork init`](../lang/project/help.mjs#L36) · Create a working project.
- [`Dict.insert`](../lang/examples/reference/DictExamples.crk#L42) · Set or replace a binding, returning a new dictionary.
- [`Set.insert`](../lang/examples/reference/SetExamples.crk#L41) · Add a member, keeping only one copy of an existing item.
- [`Json.int`](../lang/examples/reference/JsonExamples.crk#L85) · Create a JSON number from an exact integer, retaining every digit.
- [`integration`](syntax.md#reserved-words) · Reserved word
- [`interface`](syntax.md#reserved-words) · Reserved word
- [`cork interop`](../lang/project/help.mjs#L99) · Inspect JavaScript exports, data types and required adapters.
- [`Set.intersection`](../lang/examples/reference/SetExamples.crk#L56) · Keep members shared by both sets.
- [`List.intersperse`](../lang/examples/reference/ListExamples.crk#L80) · Insert a separator between neighbouring elements.
- [`INVALID_DRAFT`](diagnostics.md#invalid_draft) · Diagnostic. The proposed project overlay is invalid. Here it contains no files.
- [`INVALID_EDIT`](diagnostics.md#invalid_edit) · Diagnostic. The edit request is invalid. Here the replacement lacks a revision.
- [`Text.is_blank`](../lang/examples/reference/TextExamples.crk#L130) · Check whether text is empty or contains only ECMAScript whitespace and line terminators.
- [`Dict.is_empty`](../lang/examples/reference/DictExamples.crk#L21) · Check whether a dictionary has no keys.
- [`Prelude.is_empty`](../lang/examples/reference/PreludeExamples.crk#L96) · Check whether a foldable value contains no elements.
- [`Set.is_empty`](../lang/examples/reference/SetExamples.crk#L31) · Test whether a set has no members.
- [`Result.is_err`](../lang/examples/reference/ResultExamples.crk#L5) · Check whether a Result contains an error.
- [`Number.is_even`](../lang/examples/reference/NumberExamples.crk#L5) · Check whether an integer is divisible by two, including zero.
- [`Number.is_finite`](../lang/examples/reference/NumberExamples.crk#L50) · Reject NaN and either infinity.
- [`Text.is_letter`](../lang/examples/reference/TextExamples.crk#L182) · Check whether one Unicode scalar is a letter, including uncased scripts.
- [`Text.is_lower`](../lang/examples/reference/TextExamples.crk#L177) · Check for a single lowercase Unicode letter.
- [`Text.is_mark`](../lang/examples/reference/TextExamples.crk#L192) · Check for a single Unicode combining mark.
- [`Maybe.is_none`](../lang/examples/reference/MaybeExamples.crk#L5) · Check whether an optional value is absent. Some(0) is present.
- [`Text.is_number`](../lang/examples/reference/TextExamples.crk#L187) · Check for a Unicode number, including non-ASCII digits.
- [`Number.is_odd`](../lang/examples/reference/NumberExamples.crk#L10) · Check for an odd integer, including negative values.
- [`Prelude.is_ok`](../lang/examples/reference/PreludeExamples.crk#L329) · Check whether a Result represents success.
- [`Prelude.is_some`](../lang/examples/reference/PreludeExamples.crk#L324) · Check whether a Maybe contains a value.
- [`Text.is_space`](../lang/examples/reference/TextExamples.crk#L197) · Check for one ECMAScript whitespace or line terminator character.
- [`Set.is_subset`](../lang/examples/reference/SetExamples.crk#L66) · Check whether every member of the first set belongs to the second.
- [`Text.is_upper`](../lang/examples/reference/TextExamples.crk#L172) · Check for a single uppercase Unicode letter.
- [`Date.iso`](../lang/examples/reference/DateExamples.crk#L40) · Format a date as zero-padded ISO text.

## J

- [`Prelude.join`](../lang/examples/reference/PreludeExamples.crk#L151) · Combine a nonempty collection using its Semigroup operation. An empty collection gives None.
- [`Text.join`](../lang/examples/reference/TextExamples.crk#L80) · Join a list of strings with a separator between items.

## K

- [`Dict.keys`](../lang/examples/reference/DictExamples.crk#L72) · List distinct keys in ascending order.

## L

- [`Prelude.last`](../lang/examples/reference/PreludeExamples.crk#L161) · Get the final item of a list if present.
- [`law`](syntax.md#reserved-words) · Reserved word
- [`Number.lcm`](../lang/examples/reference/NumberExamples.crk#L25) · Find the least common multiple. Either input being zero gives zero.
- [`Date.leap_year`](../lang/examples/reference/DateExamples.crk#L20) · Check whether the Gregorian year has a February 29, including the century rule.
- [`cork learn`](../lang/project/help.mjs#L43) · Read the short guide, an agent prompt, a topic, a command or a sample.
- [`Prelude.left`](../lang/examples/reference/PreludeExamples.crk#L335) · Extract the first component of a pair.
- [`Prelude.length`](../lang/examples/reference/PreludeExamples.crk#L91) · Count elements in a foldable value, including lists and optional values.
- [`cork library`](../lang/project/help.mjs#L46) · Browse available modules and signatures.
- [`Text.lines`](../lang/examples/reference/TextExamples.crk#L120) · Split on CR, LF or CRLF and preserve blank lines, including a trailing one.
- [`Json.list_of`](../lang/examples/reference/JsonExamples.crk#L41) · Decode JSON array items. Prefix the reader's Missing and Expected errors with the item index and pass Invalid through unchanged.
- [`Logging.Log.write`](../lang/examples/reference/LoggingExamples.crk#L6) · Write a structured log entry with a level, a message and typed fields, redacting secrets.
- [`Text.lower`](../lang/examples/reference/TextExamples.crk#L5) · Convert to Unicode lowercase without a locale.
- [`cork lsp`](../lang/project/help.mjs#L131) · Serve editor features over stdio.
- [`Prelude.lte`](../lang/examples/reference/PreludeExamples.crk#L9) · Compare two ordered values for less than or equal.

## M

- [`Prelude.map`](../lang/examples/reference/PreludeExamples.crk#L25) · Transform every value inside a functor such as a list, Maybe or successful Result.
- [`Set.map`](../lang/examples/reference/SetExamples.crk#L81) · Transform members and collapse any duplicates in the result.
- [`Maybe.map2`](../lang/examples/reference/MaybeExamples.crk#L30) · Combine two present values with a pure function. A missing input gives None.
- [`Result.map2`](../lang/examples/reference/ResultExamples.crk#L41) · Combine two successes or return the first error in argument order.
- [`Text.map_chars`](../lang/examples/reference/TextExamples.crk#L40) · Transform each character and concatenate the replacements.
- [`Result.map_error`](../lang/examples/reference/ResultExamples.crk#L28) · Transform only the error side of a Result, preserving a success.
- [`List.map_ok`](../lang/examples/reference/ListExamples.crk#L105) · Apply a fallible pure transform and collect successes or return the first error.
- [`Dict.map_values`](../lang/examples/reference/DictExamples.crk#L82) · Transform each value using its key, retaining the original keys.
- [`match`](syntax.md#reserved-words) · Reserved word
- [`Prelude.max`](../lang/examples/reference/PreludeExamples.crk#L254) · Return the larger of two ordered values.
- [`Prelude.maximum`](../lang/examples/reference/PreludeExamples.crk#L146) · Find the largest value, returning None when empty.
- [`cork mcp`](../lang/project/help.mjs#L133) · Serve read-only project tools to a coding agent.
- [`Number.mean`](../lang/examples/reference/NumberExamples.crk#L80) · Calculate the arithmetic average of a list of decimals, or None for an empty list.
- [`Number.median`](../lang/examples/reference/NumberExamples.crk#L85) · Sort decimals and average the two middle values for even counts. An empty list gives None.
- [`Dict.merge`](../lang/examples/reference/DictExamples.crk#L94) · Combine dictionaries. The right side replaces any shared keys.
- [`Prelude.milliseconds`](../lang/examples/reference/PreludeExamples.crk#L446) · Construct a duration from a count of milliseconds.
- [`Prelude.min`](../lang/examples/reference/PreludeExamples.crk#L249) · Return the smaller of two ordered values.
- [`Prelude.minimum`](../lang/examples/reference/PreludeExamples.crk#L141) · Find the smallest value, returning None when empty.
- [`MISSING_EFFECT`](diagnostics.md#missing_effect) · Diagnostic. The body uses a service or failure absent from the signature.
- [`MISSING_END`](diagnostics.md#missing_end) · Diagnostic. A block is still open. Here the inner module needs an end.
- [`MISSING_SIGNATURE`](diagnostics.md#missing_signature) · Diagnostic. An equation has no matching preceding signature.
- [`Prelude.mod`](../lang/examples/reference/PreludeExamples.crk#L274) · Find the remainder after floor division. A zero divisor gives None.
- [`module`](syntax.md#reserved-words) · Reserved word
- [`MODULE_NOT_FOUND`](diagnostics.md#module_not_found) · Diagnostic. Import resolution cannot find this module.
- [`Date.month`](../lang/examples/reference/DateExamples.crk#L10) · Read the month number from 1 to 12.
- [`cork mutate`](../lang/project/help.mjs#L123) · Assess which changes the tests can detect.

## N

- [`needs`](syntax.md#reserved-words) · Reserved word
- [`Money.negate`](../lang/examples/reference/MoneyExamples.crk#L32) · Reverse the sign of an amount.
- [`Text.nfc`](../lang/examples/reference/TextExamples.crk#L162) · Normalize Unicode to canonical composed form, combining equivalent spellings.
- [`Text.nfkd`](../lang/examples/reference/TextExamples.crk#L167) · Normalize Unicode to compatibility decomposed form, splitting accents and ligatures.
- [`NON_EXHAUSTIVE`](diagnostics.md#non_exhaustive) · Diagnostic. Some inputs have no matching branch.
- [`not`](syntax.md#operator-precedence) · Operator
- [`not`](syntax.md#reserved-words) · Reserved word
- [`Json.nullable`](../lang/examples/reference/JsonExamples.crk#L36) · Decode explicit JSON null as None and apply the reader to other values.

## O

- [`Money.of`](../lang/examples/reference/MoneyExamples.crk#L5) · Construct an amount from a currency marker and exact minor units.
- [`Prelude.of`](../lang/examples/reference/PreludeExamples.crk#L35) · Lift a value into an applicative context. Use the result type to choose the context.
- [`opaque`](syntax.md#reserved-words) · Reserved word
- [`or`](syntax.md#operator-precedence) · Operator
- [`or`](syntax.md#reserved-words) · Reserved word
- [`Maybe.or_else`](../lang/examples/reference/MaybeExamples.crk#L10) · Keep a present value or lazily try the next optional lookup.

## P

- [`parallel`](syntax.md#reserved-words) · Reserved word
- [`Csv.parse`](../lang/examples/reference/CsvExamples.crk#L5) · Read CSV text with quoted delimiters and embedded line breaks. Malformed data gives an offset.
- [`Date.parse`](../lang/examples/reference/DateExamples.crk#L35) · Parse a strict ISO date in YYYY-MM-DD form. Invalid dates give None.
- [`Json.parse`](../lang/examples/reference/JsonExamples.crk#L5) · Read JSON without rounding large IDs or discarding duplicate keys.
- [`Number.parse`](../lang/examples/reference/NumberExamples.crk#L55) · Read a finite float from decimal text with an optional exponent. Overflow gives None.
- [`cork parse`](../lang/project/help.mjs#L97) · Inspect the lossless source tree.
- [`Prelude.parse_decimal`](../lang/examples/reference/PreludeExamples.crk#L309) · Parse decimal text with at most six fractional places, without exponent notation.
- [`Prelude.parse_float`](../lang/examples/reference/PreludeExamples.crk#L420) · Parse a finite float with an optional exponent and no surrounding whitespace.
- [`Prelude.parse_int`](../lang/examples/reference/PreludeExamples.crk#L279) · Read a base-ten integer with optional minus sign. Spaces and fractions give None.
- [`Url.parse_query`](../lang/examples/reference/UrlExamples.crk#L25) · Parse ordered query parameters. A plus means space and a missing value becomes empty text.
- [`List.partition`](../lang/examples/reference/ListExamples.crk#L75) · Split by a predicate into passing and failing lists, preserving order in both.
- [`Result.partition`](../lang/examples/reference/ResultExamples.crk#L53) · Collect successes and errors into separate lists, keeping input order on each side.
- [`Url.path`](../lang/examples/reference/UrlExamples.crk#L15) · Build a path with a leading slash and individually escaped segments.
- [`Number.percent`](../lang/examples/reference/NumberExamples.crk#L75) · Calculate part as a percentage of total. A zero total gives None.
- [`Number.pow`](../lang/examples/reference/NumberExamples.crk#L30) · Raise an integer to a nonnegative power. Negative exponents give None.
- [`cork prelude`](../lang/project/help.mjs#L98) · Inspect the checked prelude.
- [`Prelude.prepend`](../lang/examples/reference/PreludeExamples.crk#L186) · Add an item to the beginning of a list. Pass the list first.
- [`PRIVATE_NAME`](diagnostics.md#private_name) · Diagnostic. The requested name is unknown or hidden at this module boundary.
- [`Result.problem`](../lang/examples/reference/ResultExamples.crk#L17) · Keep the error as Some or discard a success as None.
- [`Prelude.product`](../lang/examples/reference/PreludeExamples.crk#L136) · Multiply integers in a foldable container. The empty product is one.
- [`provider`](syntax.md#reserved-words) · Reserved word

## Q

- [`Url.query`](../lang/examples/reference/UrlExamples.crk#L20) · Build an escaped query string preserving repeated keys, without a leading question mark.

## R

- [`race`](syntax.md#reserved-words) · Reserved word
- [`Prelude.Random.int`](../lang/examples/reference/PreludeExamples.crk#L475) · Draw an integer between two bounds, both included. Reversed bounds fail with InvalidRange.
- [`Prelude.Random.short_id`](../lang/examples/reference/PreludeExamples.crk#L486) · Draw a short identifier of 16 lower-case letters and digits.
- [`Prelude.Random.uuid`](../lang/examples/reference/PreludeExamples.crk#L481) · Draw a version 4 UUID. Tests get a sequence fixed by their seed.
- [`List.range`](../lang/examples/reference/ListExamples.crk#L5) · Generate ascending integers from the start up to the exclusive end.
- [`Money.rate`](../lang/examples/reference/MoneyExamples.crk#L49) · Reject an exchange rate with a zero denominator.
- [`Json.read`](../lang/examples/reference/JsonExamples.crk#L103) · Read JSON text into the type the caller expects, with a decoder derived from that type.
- [`READ_ONLY_VIEW`](diagnostics.md#read_only_view) · Diagnostic. A published view permits reads only.
- [`Result.recover`](../lang/examples/reference/ResultExamples.crk#L34) · Try a fallible fallback for an error. A success passes through untouched.
- [`List.reduce`](../lang/examples/reference/ListExamples.crk#L120) · Fold with the first element as the seed, returning None for an empty list.
- [`Prelude.reject`](../lang/examples/reference/PreludeExamples.crk#L211) · Remove the items for which the predicate returns true.
- [`Dict.remove`](../lang/examples/reference/DictExamples.crk#L48) · Delete a binding if present and preserve the previous dictionary.
- [`Set.remove`](../lang/examples/reference/SetExamples.crk#L46) · Remove a member if present, returning a new set.
- [`List.remove_at`](../lang/examples/reference/ListExamples.crk#L90) · Delete the element at a zero-based index if present.
- [`List.repeat`](../lang/examples/reference/ListExamples.crk#L10) · Create a list of n copies of a value, empty for nonpositive counts.
- [`Text.replace`](../lang/examples/reference/TextExamples.crk#L105) · Replace all non-overlapping literal matches. An empty search leaves the string unchanged.
- [`cork replay`](../lang/project/help.mjs#L120) · Reproduce a counterexample with the saved seed and shrink path.
- [`HttpClient.request`](../lang/examples/reference/HttpClientExamples.crk#L5) · Describe an HTTP request with a method and URL, no headers and no body.
- [`retry`](syntax.md#reserved-words) · Reserved word
- [`Prelude.reverse`](../lang/examples/reference/PreludeExamples.crk#L181) · Reverse the order of items in a list.
- [`Prelude.right`](../lang/examples/reference/PreludeExamples.crk#L340) · Extract the second component of a pair.
- [`Number.round`](../lang/examples/reference/NumberExamples.crk#L45) · Round a finite float to the nearest integer, breaking exact ties toward even.
- [`cork roundtrip`](../lang/project/help.mjs#L96) · Check lossless and formatted source round trips.
- [`cork run`](../lang/project/help.mjs#L108) · Execute a zero-argument main with real services.
- [`List.runs_by`](../lang/examples/reference/ListExamples.crk#L45) · Group adjacent items with equal keys. Nonadjacent runs stay separate.

## S

- [`Dict.same`](../lang/examples/reference/DictExamples.crk#L112) · Compare dictionary contents independently of insertion order and tree shape.
- [`Prelude.same`](../lang/examples/reference/PreludeExamples.crk#L86) · Compare observations using a supplied Observe implementation, seed and size.
- [`Set.same`](../lang/examples/reference/SetExamples.crk#L71) · Compare set members regardless of insertion order.
- [`Text.scalar`](../lang/examples/reference/TextExamples.crk#L157) · Turn a valid Unicode scalar number into one character. Surrogates give None.
- [`Money.scale`](../lang/examples/reference/MoneyExamples.crk#L37) · Multiply a price by an integer quantity.
- [`List.scan`](../lang/examples/reference/ListExamples.crk#L100) · Collect the initial accumulator followed by every running total or intermediate result.
- [`cork search`](../lang/project/help.mjs#L73) · Find functions by compatible signature.
- [`Prelude.seconds`](../lang/examples/reference/PreludeExamples.crk#L440) · Construct a duration from a count of seconds.
- [`Text.segments`](../lang/examples/reference/TextExamples.crk#L55) · Group adjacent characters by key, preserving separators and spacing.
- [`List.sequence`](../lang/examples/reference/ListExamples.crk#L110) · Turn a list of results into a result of a list, keeping the first error.
- [`service`](syntax.md#reserved-words) · Reserved word
- [`Prelude.show`](../lang/examples/reference/PreludeExamples.crk#L56) · Format a value as readable Cork text with quotes and escapes for strings.
- [`cork show`](../lang/project/help.mjs#L71) · Inspect one declaration and its users.
- [`Number.sign`](../lang/examples/reference/NumberExamples.crk#L15) · Return -1 for a negative integer, 0 for zero and 1 for a positive integer.
- [`SIGNATURE_SYNTAX`](diagnostics.md#signature_syntax) · Diagnostic. The parameter or arrow syntax is invalid.
- [`Dict.singleton`](../lang/examples/reference/DictExamples.crk#L11) · Create a dictionary with one key and value.
- [`Set.singleton`](../lang/examples/reference/SetExamples.crk#L11) · Build a set containing one item.
- [`Dict.size`](../lang/examples/reference/DictExamples.crk#L16) · Count distinct dictionary keys in constant time.
- [`Set.size`](../lang/examples/reference/SetExamples.crk#L26) · Count distinct members of a set.
- [`Text.slice`](../lang/examples/reference/TextExamples.crk#L15) · Extract a substring by scalar offsets, excluding the end. Negative offsets count from the right.
- [`Prelude.sort`](../lang/examples/reference/PreludeExamples.crk#L221) · Sort values in ascending order using their Ord implementation.
- [`Prelude.sort_by`](../lang/examples/reference/PreludeExamples.crk#L226) · Sort by a computed key in ascending order. Ties retain input order.
- [`SOURCE_ERROR`](diagnostics.md#source_error) · Diagnostic. A located source error has no more specific code. Here the equation lacks a right side.
- [`List.span`](../lang/examples/reference/ListExamples.crk#L40) · Split a list at the first element that fails the predicate.
- [`Text.span`](../lang/examples/reference/TextExamples.crk#L50) · Split off the longest prefix whose characters satisfy a predicate.
- [`Prelude.split`](../lang/examples/reference/PreludeExamples.crk#L430) · Split at a literal delimiter and keep empty fields. An empty delimiter separates scalars.
- [`List.split_at`](../lang/examples/reference/ListExamples.crk#L35) · Divide a list into its first n elements and the remaining suffix.
- [`STALE_REVISION`](diagnostics.md#stale_revision) · Diagnostic. The saved bytes differ from the revision used to prepare this edit.
- [`Date.start_utc`](../lang/examples/reference/DateExamples.crk#L60) · Get the Unix timestamp in milliseconds at midnight UTC for the given date.
- [`Text.starts_with`](../lang/examples/reference/TextExamples.crk#L90) · Check for a literal prefix.
- [`state`](syntax.md#reserved-words) · Reserved word
- [`Json.stringify`](../lang/examples/reference/JsonExamples.crk#L95) · Encode compact JSON after validating the spelling of every number.
- [`Text.strip_prefix`](../lang/examples/reference/TextExamples.crk#L110) · Remove the prefix once if present. A mismatch gives None.
- [`Text.strip_suffix`](../lang/examples/reference/TextExamples.crk#L115) · Remove the suffix once if present. A mismatch gives None.
- [`Money.sub`](../lang/examples/reference/MoneyExamples.crk#L26) · Subtract a payment from the balance.
- [`SignIn.subject`](../lang/examples/reference/SignInExamples.crk#L20) · Read who a verified identity names. Only a verified token gives an identity.
- [`succeeds`](syntax.md#reserved-words) · Reserved word
- [`Money.sum`](../lang/examples/reference/MoneyExamples.crk#L42) · Total a list in one currency, including the empty list.
- [`Prelude.sum`](../lang/examples/reference/PreludeExamples.crk#L131) · Add integers in a foldable container. The empty sum is zero.

## T

- [`TABLE_OWNERSHIP`](diagnostics.md#table_ownership) · Diagnostic. A different module owns this table.
- [`Prelude.take`](../lang/examples/reference/PreludeExamples.crk#L171) · Keep up to the first n list elements. Nonpositive counts give an empty list.
- [`Text.take`](../lang/examples/reference/TextExamples.crk#L20) · Keep the first n Unicode scalars, or the full text if shorter.
- [`List.take_while`](../lang/examples/reference/ListExamples.crk#L60) · Keep the longest prefix whose items pass the test.
- [`test`](syntax.md#reserved-words) · Reserved word
- [`Prelude.text_category`](../lang/examples/reference/PreludeExamples.crk#L405) · Classify one scalar as upper, lower, letter, number, mark, space or other.
- [`Prelude.text_code`](../lang/examples/reference/PreludeExamples.crk#L385) · Return the code point of one Unicode scalar. Empty and longer strings give None.
- [`Prelude.text_ends_with`](../lang/examples/reference/PreludeExamples.crk#L375) · Check for a specific literal suffix.
- [`Prelude.text_index`](../lang/examples/reference/PreludeExamples.crk#L380) · Find the first occurrence of a substring and return its Unicode scalar offset.
- [`TEXT_INTERPOLATION`](diagnostics.md#text_interpolation) · Diagnostic. A Text literal contains a placeholder such as `${name}` after escapes are decoded. Cork keeps the placeholder as text. Check reports one entry per matching literal in `warnings`. Exit status stays zero.
- [`Prelude.text_join`](../lang/examples/reference/PreludeExamples.crk#L365) · Join strings using the labelled separator.
- [`Prelude.text_length`](../lang/examples/reference/PreludeExamples.crk#L345) · Count Unicode scalar values. An emoji can use more than one UTF-16 code unit.
- [`Prelude.text_lower`](../lang/examples/reference/PreludeExamples.crk#L350) · Convert a string to lowercase with locale-independent Unicode rules.
- [`Prelude.text_nfc`](../lang/examples/reference/PreludeExamples.crk#L395) · Apply canonical Unicode composition.
- [`Prelude.text_nfkd`](../lang/examples/reference/PreludeExamples.crk#L400) · Apply compatibility decomposition to Unicode text.
- [`Prelude.text_scalar`](../lang/examples/reference/PreludeExamples.crk#L390) · Build one character from a validated Unicode scalar number.
- [`Prelude.text_slice`](../lang/examples/reference/PreludeExamples.crk#L360) · Slice text by zero-based Unicode scalar offsets with an exclusive end.
- [`Prelude.text_starts_with`](../lang/examples/reference/PreludeExamples.crk#L370) · Check for a specific literal prefix.
- [`Prelude.text_upper`](../lang/examples/reference/PreludeExamples.crk#L355) · Convert a string to uppercase with locale-independent Unicode rules.
- [`then`](syntax.md#reserved-words) · Reserved word
- [`Number.to_cents`](../lang/examples/reference/NumberExamples.crk#L70) · Convert money to integer cents. Round exact decimal ties to even.
- [`Prelude.to_decimal`](../lang/examples/reference/PreludeExamples.crk#L299) · Convert an integer to an exact Decimal.
- [`Prelude.to_float`](../lang/examples/reference/PreludeExamples.crk#L289) · Convert an integer to a binary float, which can lose precision for large values.
- [`Prelude.to_list`](../lang/examples/reference/PreludeExamples.crk#L101) · Collect the elements of a foldable value in fold order.
- [`Set.to_list`](../lang/examples/reference/SetExamples.crk#L21) · List set members in ascending order.
- [`Maybe.to_result`](../lang/examples/reference/MaybeExamples.crk#L40) · Turn a missing value into a chosen error and a present value into Ok.
- [`SignIn.Tokens.verify`](../lang/examples/reference/SignInExamples.crk#L9) · Verify a token. This provider stands in for the host and refuses every token.
- [`Text.tokens`](../lang/examples/reference/TextExamples.crk#L60) · Split at runs of separator characters and discard empty fields.
- [`Prelude.traverse`](../lang/examples/reference/PreludeExamples.crk#L51) · Run a pure transform and collect its applicative results, such as a Maybe of a list.
- [`Prelude.trim`](../lang/examples/reference/PreludeExamples.crk#L435) · Remove leading and trailing ASCII spaces, tabs, CR and LF. Use Text.trim for ECMAScript whitespace and line terminators.
- [`Text.trim`](../lang/examples/reference/TextExamples.crk#L65) · Strip ECMAScript whitespace and line terminators from both ends of a string.
- [`Text.trim_by`](../lang/examples/reference/TextExamples.crk#L70) · Strip matching characters from both ends, keeping interior matches.
- [`true`](syntax.md#reserved-words) · Reserved word
- [`Number.truncate`](../lang/examples/reference/NumberExamples.crk#L40) · Round a finite float toward zero, discarding the fractional part.
- [`type`](syntax.md#reserved-words) · Reserved word
- [`TYPE_MISMATCH`](diagnostics.md#type_mismatch) · Diagnostic. The expression has a different type from the one required.
- [`TYPED_FAILURE`](diagnostics.md#typed_failure) · Diagnostic. Running main raised an unhandled typed failure.

## U

- [`UNEXPECTED_END`](diagnostics.md#unexpected_end) · Diagnostic. An end has no matching opener.
- [`UNFILLED_HOLE`](diagnostics.md#unfilled_hole) · Diagnostic. A placeholder remains in the program.
- [`Prelude.unfold`](../lang/examples/reference/PreludeExamples.crk#L425) · Generate a list by emitting a value and the next state until a step returns None.
- [`Set.union`](../lang/examples/reference/SetExamples.crk#L51) · Combine all members of either set.
- [`Prelude.unique`](../lang/examples/reference/PreludeExamples.crk#L216) · Remove duplicate elements, keeping the first occurrence in original order.
- [`List.unique_by`](../lang/examples/reference/ListExamples.crk#L95) · Remove duplicates by key, keeping the first example of each key in order.
- [`UNKNOWN_DECLARATION`](diagnostics.md#unknown_declaration) · Diagnostic. A type, service or error name is unknown.
- [`UNKNOWN_FIELD`](diagnostics.md#unknown_field) · Diagnostic. The record has no field with that name.
- [`UNKNOWN_NAME`](diagnostics.md#unknown_name) · Diagnostic. No visible value has this name.
- [`List.unzip`](../lang/examples/reference/ListExamples.crk#L30) · Separate a list of pairs into two lists in input order.
- [`Dict.update`](../lang/examples/reference/DictExamples.crk#L54) · Change a binding using its optional old value. Returning None deletes the key.
- [`List.update_at`](../lang/examples/reference/ListExamples.crk#L85) · Transform the element at a zero-based index. An invalid index keeps all elements.
- [`Text.upper`](../lang/examples/reference/TextExamples.crk#L10) · Convert to Unicode uppercase. One character can expand to several.

## V

- [`Result.value`](../lang/examples/reference/ResultExamples.crk#L11) · Keep the successful value as Some or discard the error as None.
- [`Dict.values`](../lang/examples/reference/DictExamples.crk#L77) · List values in ascending key order, keeping duplicate values.
- [`Maybe.values`](../lang/examples/reference/MaybeExamples.crk#L45) · Drop None and unwrap every Some in input order, including false and zero.
- [`cork verify`](../lang/project/help.mjs#L111) · Run tests, laws and service contracts.
- [`cork version`](../lang/project/help.mjs#L35) · Identify the compiler, runtime and platform.

## W

- [`cork watch`](../lang/project/help.mjs#L126) · Recheck, rebuild or verify a project on changes.
- [`Date.weekday`](../lang/examples/reference/DateExamples.crk#L65) · Find the ISO weekday from Monday 1 through Sunday 7.
- [`when`](syntax.md#reserved-words) · Reserved word
- [`cork why`](../lang/project/help.mjs#L77) · Trace static dependencies for a check or declaration.
- [`with`](syntax.md#reserved-words) · Reserved word
- [`Result.with_default`](../lang/examples/reference/ResultExamples.crk#L23) · Unwrap Ok or supply an eager default for Err.
- [`Text.words`](../lang/examples/reference/TextExamples.crk#L125) · Split a string on ECMAScript whitespace and line terminators and skip empty words.

## Y

- [`Date.year`](../lang/examples/reference/DateExamples.crk#L5) · Read the Gregorian year from a date.

## Z

- [`Money.zero`](../lang/examples/reference/MoneyExamples.crk#L10) · Start with zero in a specified currency.
- [`Maybe.zip`](../lang/examples/reference/MaybeExamples.crk#L25) · Pair two optional values if both are present.
- [`Prelude.zip`](../lang/examples/reference/PreludeExamples.crk#L201) · Pair corresponding elements up to the length of the shorter list.
- [`List.zip_with`](../lang/examples/reference/ListExamples.crk#L25) · Combine two lists pairwise up to the end of the shorter one.
- [`TimeZone.Zones.format`](../lang/examples/reference/TimeZoneExamples.crk#L49) · Format a date for a locale the host supplies.
- [`TimeZone.Zones.resolve`](../lang/examples/reference/TimeZoneExamples.crk#L29) · A skipped local time returns both readings for the program to choose from.
- [`TimeZone.Zones.to_zone`](../lang/examples/reference/TimeZoneExamples.crk#L14) · Read an instant in a named zone. This provider stands in for the host in a test.
