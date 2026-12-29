import { readFileSync } from 'node:fs'
import { codeBox, escape, icon, highlight, copyButton } from './markup.mjs'
import { previewLesson } from '../lang/playground/build.mjs'
import { guideStart, libraryStart } from './pages.mjs'

const questions = [
  ['I already use TypeScript. Why add Cork?',
    'If your team already handles services and failures consistently, you may be happy where you are. Cork makes those conventions checkable through calls. Try it on one rule where a missed failure or an unexpected side effect would hurt. <a href="docs/why-cork.html">Compare the trade-offs</a>.'],
  ['Will my team need to rewrite the app?',
    'Keep the UI, framework, SDKs and deployment. Import one generated module and compare its output with the existing implementation. <a href="docs/adoption.html">Try a reversible adoption</a>.'],
  ['What does a build produce?',
    'ES modules, TypeScript declarations and a shared JavaScript runtime. You can deploy the generated files and any adapters with your application. The compiler runs at build time. <a href="docs/compiler.html#build-a-project">See the project layout</a>.'],
  ['How much can the checker guarantee?',
    'It checks Cork types, pattern coverage, services and typed failures. A JavaScript adapter can still perform undeclared work. A sampled law can miss a case. Keep host adapters small and test them against the actual system. <a href="docs/testing.html">Read the test results</a>.'],
  ['Can I use this with a coding agent?',
    '<a href="docs/prompts.html">Choose a starter prompt</a> and use <code>cork init --agent</code> in a new project. Your agent can inspect callers, check an unsaved draft against other modules and get suggested edits through the CLI or a read-only MCP server. <a href="docs/tooling.html">Set up your tools</a>.'],
  ['Does Cork send my code or feedback anywhere?',
    'Feedback collection is off by default. An authorised session records evidence locally. The optional contribution tool uses a private inbox on this machine. It makes no network requests. <a href="docs/privacy.html">Read the Feedback Privacy Charter</a>.'],
  ['How do I control upgrades?',
    'Pin a full source revision or an archive and lockfile. Keep the compiler, runtime and library together. Test a candidate on a copy of your app, compare behaviour and keep the previous build for rollback. <a href="docs/stability.html">Read the Cork Stability Charter</a>.'],
  ['Is this ready for production?',
    'Cork is a developer preview. Start with a reversible change. Compatibility checks cover selected historical programs and interfaces. Syntax and generated interfaces can still change during preview. Run your own integration tests before upgrading. <a href="docs/changes.html">Read the release notes</a>.']
]

function previewProgram(code) {
  return code.trimEnd().split('\n').map((line,i)=>
    '<span class="line'+(line.includes('Printer.print(name)')?' bug':'')+'" data-line="'+(i+1)+'">'+highlight(line)+'</span>').join('\n')
}

export function home(version,total) {
  const {source,fixed} = previewLesson()
  const read = file=>readFileSync('lang/examples/library/'+file,'utf8')
  const host = read('report.mjs').replace(' console.log','\n  console.log')
  const tag = read('Tags.crk').split('\ntest')[0]
  const check = '<a href="playground.html#Print%20preview" class="under">Edit in playground</a>'
  return `
<main id="main" tabindex="-1">
  <section class="frame hero">
    <div class="intro">
      <div class="eyebrow"><i></i>Developer preview</div>
      <h1>Cork evolves.<br><span class="underlined">You set the pace<em>.</em><svg viewBox="0 0 530 31" aria-hidden="true" preserveAspectRatio="none"><path d="M4 21Q229 -6 519 12L524 19Q301 8 15 29Z"/><path d="M45 25Q272 1 480 23Q236 11 46 30Z"/></svg></span></h1>
      <p>Cork is a typed language that compiles to JavaScript. Reports from developers and AI agents guide improvements. You decide when your app upgrades.</p>
      <div class="choices">
        <a class="button primary" href="docs/prompts.html">Start with an agent</a>
        <a class="button plain" href="playground.html">${icon('play')}Playground</a>
      </div>
      <div class="hero-links">
        <a class="under terminal-start" href="${guideStart}#from-a-checkout">${icon('terminal')}Terminal setup</a>
        <a class="under" href="#evolution">How Cork evolves</a>
        <a class="under" href="docs/stability.html">Stability Charter</a>
      </div>
    </div>
    <img class="runner" src="assets/cork.svg" alt="Cork races past in orange sneakers, carrying a passing check." width="600" height="480">
  </section>
  <section id="preview" class="band">
    <div class="frame split">
      <div class="pitch">
        <div class="eyebrow"><i></i>Try the checker</div>
        <h2>The button said Preview.<br>The printer disagreed.</h2>
        <p>A teammate borrows one line from checkout. The greeting still looks right. Every preview now costs a sheet of paper.</p>
        <div id="explanation"><p>Can you spot the line that broke the promise in <code>Text -&gt; Text</code>?</p></div>
        <div class="choices">
          <button id="detect" class="button ink">${icon('play')}Check preview</button>
          <button id="fix" hidden class="button primary">${icon('ok')}Remove print call</button>
          <button id="retry" hidden class="button plain">${icon('restart')}Try again</button>
          ${check}
        </div>
      </div>
      <div class="snippet live" aria-label="Print preview exercise">
        <div class="snippet-row"><span class="file-label">${icon('file')}Preview.crk</span><div class="tools">
          <button id="share" title="Copy example link" class="icon-button" aria-label="Copy example link">${icon('link')}</button>${copyButton()}
        </div></div>
        <pre tabindex="0"><code class="language-crk">${previewProgram(source)}</code></pre>
        <output class="results" id="verdict" aria-live="polite">Ready to check in your browser.</output>
      </div>
      <template id="initial">${previewProgram(source)}</template>
      <template id="repaired">${previewProgram(fixed)}</template>
      <noscript>Enable JavaScript to run the example, or <a href="docs/effects.html">read the explanation</a>.</noscript>
    </div>
  </section>
  <section class="frame promises">
    <div class="eyebrow"><i></i>Read the signature</div>
    <h2>What happens when I call this?</h2>
    <p class="measure">One line tells the next developer what to supply and what could go wrong.</p>
    <div class="contract" aria-label="Signature for print_card">
      <code>print_card : Text -&gt; Unit</code>
      <a href="docs/effects.html"><code>needs Printer</code></a>
      <a href="docs/effects.html#handle-one-failure"><code>fails OutOfPaper</code></a>
    </div>
    <div class="explain">
      <div><h3>One job</h3><p>Send text to the printer. The return type <code>Unit</code> tells you there’s no data to use afterwards.</p></div>
      <div><h3>One dependency</h3><p>Callers must provide a printer or declare the same need. A test can supply an in-memory stand-in.</p></div>
      <div><h3>One way to fail</h3><p>Handle the empty tray here, or let the caller decide. Cork checks what gets through.</p></div>
    </div>
    <a class="under" href="docs/services.html">Test a real timeout with a simulated clock</a>
  </section>
  <section id="evolution" class="frame split evolution">
    <div class="pitch">
      <div class="eyebrow"><i></i>How Cork evolves</div>
      <h2>One report. One fix.<br>Same callback.</h2>
      <p>Developers and coding agents can record what worked, what failed and how they fixed it. Collection is opt-in and local. You control what enters a private inbox. Try the process offline with three invented projects.</p>
      <p>Maintainers reproduce the problem and try the smallest fix first. Sometimes a better example is enough. A change that breaks a protected program or alters its behaviour blocks a compatible release.</p>
      <div class="choices">
        <a class="button primary" href="docs/contribute.html">Help improve Cork</a>
        <a class="under" href="docs/privacy.html">Feedback Privacy Charter</a>
        <a class="under" href="docs/feedback.html">Record feedback locally</a>
        <a class="under" href="docs/stability.html#executable-gates">See the compatibility checks</a>
      </div>
    </div>
    <article class="cycle">
      <div class="eyebrow">Improvement cycle 01</div>
      <h3>The callback that passed the build</h3>
      <ol>
        <li><strong>Reported in an application</strong><p>A JavaScript callback named <code>decode</code> compiled and ran. Fresh verification rejected it as a duplicate.</p></li>
        <li><strong>Reproduced in one module</strong><p>The verifier confused the callback with a built-in operation. Cork now checks the two separately. The app keeps <code>decode</code>.</p></li>
        <li><strong>Kept as a regression test</strong><p>The test checks that the callback works and that Cork still rejects a genuine duplicate.</p></li>
      </ol>
    </article>
  </section>
  <section class="band">
    <div class="frame split adopt">
      <div class="pitch">
        <div class="eyebrow"><i></i>JavaScript &amp; TypeScript</div>
        <h2>Keep your stack.<br>Move one rule.</h2>
        <p>Turn a line of text into a word count. Write the rule in Cork and call it from JavaScript. Your editor gets the generated TypeScript declarations.</p>
        <div class="choices"><a class="button plain" href="docs/adoption.html">Add a module</a>
        <a class="under" href="docs/prompts.html#rewrite-my-application-in-cork">Get the full rewrite prompt</a></div>
      </div>
      <div>
        <div class="tabs" aria-label="Word counter files" role="tablist">
          <button id="tags-tab" role="tab" aria-selected="true" aria-controls="cork-file">Tags.crk</button>
          <button id="host-tab" role="tab" aria-selected="false" aria-controls="js-file" tabindex="-1">report.mjs</button>
        </div>
        <div id="cork-file" role="tabpanel" aria-labelledby="tags-tab">${codeBox(tag,{lang:'crk',title:'Cork'})}</div>
        <div id="js-file" role="tabpanel" aria-labelledby="host-tab" hidden>${codeBox(host,{lang:'js',title:'JavaScript'})}</div>
        <div class="sample-result"><span>Output</span><code>pie 1</code><code>tea 2</code></div>
      </div>
    </div>
  </section>
  <section class="frame faq">
    <div class="pitch">
      <div class="eyebrow"><i></i>Common questions</div>
      <h2>Before you commit.</h2>
      <p>Developer preview ${escape(version)}<br>Node.js 24 · ISC license<br>Created by <a class="under" href="https://github.com/dgroch">Daniel Groch</a> · Backed by <a class="under" href="https://github.com/CSTMR-AI">CSTMR</a></p>
      <a class="under" href="${libraryStart}">Browse all ${total} library examples</a>
    </div>
    <div class="answers">${questions.map(([q,a])=>'<details><summary>'+escape(q)+icon('plus')+'</summary><p>'+a+'</p></details>').join('')}</div>
  </section>
  <section class="finish"><div class="frame"><h2>Write your first Cork program.</h2><a class="button ink" href="${guideStart}">Get started</a></div></section>
</main>`
}
