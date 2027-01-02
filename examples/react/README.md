# React sample

A component that looks up stock through Cork and shows loading, success and a
typed failure ([#64](https://github.com/CSTMR-AI/cork/issues/64)). Tested with
React and React DOM 19.3.1 on Node.js 24.

From a checkout with the development dependencies installed:

~~~sh
node lang/cork build examples/react
node examples/react/browser.mjs
~~~

Open http://127.0.0.1:4175/ and look up `TEA-1`, then `TEA-9`.

## How it fits

- `src/Stock.crk` holds the lookup, the `UnknownItem` failure and the recent
  lookups.
- `stock.mjs` is the only caller of Cork. It turns results into view state.
- `use-cork.mjs` starts one application for each mounted component.
- `page.mjs` owns rendering and events. No callback goes into Cork.
- `host.mjs` is the fetch adapter. `fake-host.mjs` is answered by hand in tests.

## Cancellation

Unmounting stops the component's application. That aborts the signal of its
pending call, and a later answer renders nothing. Cork cancels a whole
application here, so components do not share one. Each has its own recent list.

## Done when

- Nothing reaches the host before a submit.
- One submit makes one host call, shows loading, then success, and lists it.
- An unknown code is a typed failure, distinct from a host fault. A host
  message never appears on screen.
- Unmounting aborts the pending call. A late answer renders nothing.
- React StrictMode leaves one live application.
- Changing a list read from Cork leaves Cork's copy unchanged.
- The browser bundle imports no Node module or server adapter.
- The sample matches the mocks at 1440px and 360px.

`node --test examples/react/react.test.mjs` checks all but the last, which is
checked by eye. It needs a local Chromium. Set `CHROMIUM` to use a particular
one. `npm run test:browser` runs it too.
