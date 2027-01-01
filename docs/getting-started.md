# Get started

Use **Node.js 24** and [clone the released line](#from-a-checkout). Run the compiler straight from the checkout without installing any npm packages. You’ll run the program below, break it twice and see which check catches each change.

**Using a coding agent?** [Copy the first prompt](prompts.md) to build a greeting-card preview. It includes examples you can check yourself.

## Try a program

You can run the example below in the [playground](../lang/playground/README.md). Change `21`, then press **Run** again. Keep an eye on both the result and the test.

~~~crk
twice : Int -> Int
twice(n) = n * 2

main : () -> Int
main() = twice(21)

test "twice doubles an input" do
  expect twice(21) == 42
end
~~~

A signature describes the input and result. The equation below it says how to get the result. `main()` has no arguments. It returns the value you see in the output. The example checks a specific input even when you change `main`.

## From a checkout

Start with the public repository’s released line, **main** (0.1.0-preview.2). This guide also covers the unreleased 0.2.0-preview.3 build. Use a matching checkout for the [features on develop](roadmap.md). Record the commit as well as the version when comparing builds.

**Not checked by the offline docs tests.** These commands fetch the repository from GitHub.

~~~sh
git clone --branch main https://github.com/CSTMR-AI/cork.git
cd cork
git rev-parse HEAD
~~~

From that directory, run the following commands. Choose another project name if `hello` already exists.

~~~sh
node --version
node lang/cork --version
node lang/cork init hello
node lang/cork check hello
node lang/cork run hello
node lang/cork verify hello --all --fresh
~~~

Expect `v24.x`, a compiler version, a project with `hello/src/Main.crk` and a result of `42`. The verification summary includes the starter test and library checks. The compiler needs no build step. For contributor tools and the website, install dependencies with `npm ci --ignore-scripts`.

### Tested platforms

CI runs on Ubuntu (`ubuntu-latest`) with Node.js 24. The package declares `node >=24`. Other Node versions and platforms, including macOS and Windows, are untested in CI.

## Break it twice

1. Open `hello/src/Main.crk`. Replace `n * 2` with `n * 3`. Run `node lang/cork check hello`. The result is still an integer, so checking passes. Run `node lang/cork verify hello --all --fresh`. The example reports a mismatch.
2. Replace `n * 3` with `"forty-two"`, including the quotes. Check again. This time the type checker rejects the function before it runs.
3. Restore `n * 2`. Run `node lang/cork build hello`. The compiler writes JavaScript, declarations and runtime support to `hello/generated/`. Change the source when you want different output.

## Use a source ZIP

Without Git, extract a trusted source ZIP and open the directory containing `lang/cork` and `package.json`. Run the [checkout commands](#from-a-checkout) starting at `node --version`. Keep the archive and its revision information for reproducibility.

## Install in an application

If you already use Cork, [review the three breaking changes](migration.md#upgrade-to-020-preview3) before replacing your pin.

The npm package named `cork` belongs to an unrelated project. This preview ships as a versioned `@cstmr-ai/cork` archive. Use a trusted copy of the archive or create it from the root of this checkout.

~~~sh
npm pack --ignore-scripts
~~~

### Vendor the archive

Copy the resulting file or a trusted prebuilt archive into your application’s `vendor/` directory. The complete kit includes an archive in `cork-docs/dist/downloads`. From the directory containing the application’s `package.json`, use the exact filename you copied. The example uses this breaking preview. If you cloned `main`, substitute the filename printed by `npm pack` for the released version.

~~~sh
npm install --save-dev ./vendor/cstmr-ai-cork-0.2.0-preview.3.tgz
npx --no-install cork --version
npx --no-install cork init rules --template library
npx --no-install cork build rules
node rules/report.mjs
~~~

You should see `pie 1` and `tea 2`. Commit the archive, `package.json` and `package-lock.json` together so `npm ci --include=dev` can reproduce the install. If your project ignores `*.tgz`, add an exception for this file. A versioned artifact store is another option.

> The guides use `cork` for the command. In a checkout write `node lang/cork`. In an application use `npx --no-install cork` or run `cork` in an npm script. The compatible `crk` command also works. Avoid unqualified installs by name while this preview ships as an archive.

## Choose a starter

| Use case | Command | Try after building |
| --- | --- | --- |
| Standalone program | `cork init hello` | `cork run hello` |
| A function used by JavaScript | `cork init tags --template library` | `node tags/report.mjs` |
| TypeScript supplies a service | `cork init shop --template host` | `node shop/shop.mts` |

Add `--agent` to generate a local guide for your coding agent. A starter checks for file collisions before writing. Commit its `.gitattributes` for [GitHub highlighting](tooling.md#highlight-cork-on-github). For an existing project, [adopt one rule](adoption.md) in a subdirectory first.

## Where next

[Read Cork in ten lines](language.md), [see why the printer example fails](effects.md) or [fix an installation issue](troubleshooting.md).
