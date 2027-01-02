# React sample

A component that looks up stock through Cork and shows loading, success and a
typed failure ([#64](https://github.com/CSTMR-AI/cork/issues/64)).

## Done when

- Nothing reaches the host before a submit.
- One submit makes one host call, shows loading, then success, and lists it.
- An unknown code is a typed failure, distinct from a host fault. A host
  message never appears on screen.
- Unmounting aborts the pending call. A late answer renders nothing.
- React StrictMode leaves one live application.
- Changing a list read from Cork leaves Cork's copy unchanged.
- The browser bundle imports no Node module or server adapter.

`node --test examples/react/react.test.mjs` checks these. It needs a local
Chromium. The sample is not written yet, so the check fails.
