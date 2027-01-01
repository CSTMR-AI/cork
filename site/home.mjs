import { readFileSync } from 'node:fs'
import { codeBox, escape, icon, highlight, copyButton } from './markup.mjs'
import { previewLesson } from '../lang/playground/build.mjs'
import { guideStart, libraryStart } from './pages.mjs'

const questions = [
  ['What can I use today?',
    'A typed language that compiles to ES modules and TypeScript declarations, with checked effects, typed failures, opaque types, explicit exports, import-cycle rejection, and laws verified with generated inputs. The CLI, LSP, VS Code extension, read-only MCP server and playground all work. <a href="docs/roadmap.html">See the roadmap</a> for the exact split.'],
  ['I already use TypeScript. Why add Cork?',
    'TypeScript checks types, not structure. A strong TypeScript baseline with branded types and lint rules can achieve part of what Cork aims for, and we say so plainly. Cork exists to put module boundaries, data ownership and protected decisions inside the language, where the compiler can hold them instead of an external checklist. Try one rule first and compare. <a href="docs/why-cork.html">Compare the trade-offs</a>.'],
  ['When are module ownership and architecture diffs shipping?',
    'Nested modules, declared dependencies and <code>cork arch diff</code> are in an open pull request and have not passed review. Table ownership, currency-typed money and module cards are planned. None of them are available yet, and the site marks each one. <a href="docs/roadmap.html">Read the roadmap</a>.'],
  ['Will my team need to rewrite the app?',
    'Keep the UI, framework, SDKs and deployment. Import one generated module and compare its output with the existing implementation. <a href="docs/adoption.html">Try a reversible adoption</a>.'],
  ['Can I use this with a coding agent?',
    '<a href="docs/prompts.html">Choose a starter prompt</a> and use <code>cork init --agent</code> in a new project. Your agent can inspect callers, check an unsaved draft against other modules and get suggested edits through the CLI or a read-only MCP server. <a href="docs/tooling.html">Set up your tools</a>.'],
  ['Does Cork send my code or feedback anywhere?',
    'Feedback collection is off by default. An authorised session records evidence locally and leaves source capture off. Review and sanitise any export before you choose to share it. <a href="docs/feedback.html">Read the privacy guidance</a>.'],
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
      <h1 id="hero-headline">Architecture is<br>part of the<br><span class="underlined">program<em>.</em><svg viewBox="0 0 530 31" aria-hidden="true" preserveAspectRatio="none"><path d="M4 21Q229 -6 519 12L524 19Q301 8 15 29Z"/><path d="M45 25Q272 1 480 23Q236 11 46 30Z"/></svg></span></h1>
      <p id="hero-sub">Cork is a typed language that compiles to JavaScript. It is being built so that module boundaries, data ownership and protected decisions are part of what a program means, checked by the compiler, so AI coding agents and humans cannot quietly turn an application into a kluge.</p>
      <p class="status-note">Developer preview ${escape(version)} · <span class="status available">Available today</span> <span class="status progress">In progress</span> <span class="status planned">Planned</span> · <a class="under" href="docs/roadmap.html">see the status</a></p>
      <div class="choices">
        <a id="cta-primary" class="button primary" href="docs/prompts.html">Start with an agent</a>
        <a class="button plain" href="docs/why-cork.html">Why Cork</a>
      </div>
      <div class="hero-links">
        <a class="under terminal-start" href="${guideStart}#from-a-checkout">${icon('terminal')}Terminal setup</a>
        <a class="under" href="#evolution">How Cork evolves</a>
        <a class="under" href="docs/stability.html">Stability Charter</a>
      </div>
    </div>
    <img class="runner" src="assets/cork.svg" alt="Cork races past in orange sneakers, carrying a passing check." width="600" height="480">
  </section>
  <section class="frame status-band">
    <div class="eyebrow"><i></i>Developer preview ${escape(version)}</div>
    <h2>Where Cork stands today.</h2>
    <p class="measure">Part of the thesis already runs in the current compiler. The rest is in progress or planned, and every page marks which is which.</p>
    <div class="status-grid">
      <div class="status-card">
        <span class="status available">Available today</span>
        <h3>Checked effects, opaque types, explicit exports</h3>
        <p>Compile to ES modules and TypeScript declarations. Declare what a function <code>needs</code> and how it <code>fails</code>. Keep constructors private and reject import cycles.</p>
      </div>
      <div class="status-card">
        <span class="status progress">In progress</span>
        <h3>Nested modules and architecture diffs</h3>
        <p>Private inner modules, declared dependencies with <code>uses</code>, catch-all fan-in warnings and <code>cork arch diff</code>. Open as a pull request, not yet merged, and has not passed review.</p>
      </div>
      <div class="status-card">
        <span class="status planned">Planned</span>
        <h3>Table ownership and protected money</h3>
        <p><code>owns table</code> and read-only views, currency-typed <code>Money(Currency)</code>, narrow capabilities on exports, and generated module cards.</p>
      </div>
    </div>
    <a id="cta-docs" class="under" href="docs/roadmap.html">See the full roadmap</a>
  </section>
  <section id="preview" class="band">
    <div class="frame split">
      <div class="pitch">
        <div class="eyebrow"><i></i>Available today · try the checker</div>
        <h2>The button said Preview.<br>The printer disagreed.</h2>
        <p>A teammate borrows one line from checkout. The greeting still looks right. Every preview now costs a sheet of paper. This is the part of the thesis that works now: the signature says what a function needs and how it can fail, and the checker holds the promise.</p>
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
    <div class="eyebrow"><i></i>The thesis</div>
    <h2>Architecture should be part of what a program means.</h2>
    <p class="measure">A rule about meaning cannot be gamed the way a count or a convention can.</p>
    <div class="contract" aria-label="Future signature for paying a refund">
      <code>pay : ApprovedRefund -&gt; Receipt</code>
      <code>needs PaymentProvider</code>
      <code>fails ProviderError</code>
    </div>
    <p class="sketch">Design sketch. <code>ApprovedRefund</code> is an opaque type today; the module-ownership parts that keep only billing able to construct it are planned.</p>
    <div class="explain">
      <div><h3>Boundaries <span class="status partial">Partly today</span></h3><p>Explicit exports and flat import-cycle rejection ship today. Nested modules, declared dependencies and architecture diffs are in progress.</p></div>
      <div><h3>Ownership <span class="status planned">Planned</span></h3><p>One module owns each table. Others read only through views the owner publishes, and cross-module writes name the owner.</p></div>
      <div><h3>Protected decisions <span class="status available">Opaque today</span></h3><p>Paying a refund requires an <code>ApprovedRefund</code> only the billing module can construct. No shortcut compiles.</p></div>
    </div>
    <a class="under" href="docs/why-cork.html">Read the full argument</a>
  </section>
  <section id="evolution" class="frame split evolution">
    <div class="pitch">
      <div class="eyebrow"><i></i>How Cork evolves</div>
      <h2>One report. One fix.<br>Same callback.</h2>
      <p>Developers and coding agents can record what worked, what failed and how they fixed it. Collection is opt-in and local. You review what leaves your machine.</p>
      <p>Maintainers reproduce the problem and try the smallest fix first. Sometimes a better example is enough. A change that breaks a protected program or alters its behaviour blocks a compatible release.</p>
      <div class="choices">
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
      <p>Developer preview ${escape(version)}<br>Node.js 24 · ISC license<br>Created by <a class="under" href="https://github.com/dgroch">Daniel Groch</a> · Backed by <a class="under" href="https://github.com/CSTMR-AI">CSTMR</a><br><a class="under" href="docs/roadmap.html">Roadmap and status</a></p>
      <a class="under" href="${libraryStart}">Browse all ${total} library examples</a>
    </div>
    <div class="answers">${questions.map(([q,a])=>'<details><summary>'+escape(q)+icon('plus')+'</summary><p>'+a+'</p></details>').join('')}</div>
  </section>
  <section class="finish"><div class="frame"><h2>Start with one rule the compiler can hold.</h2><a class="button ink" href="${guideStart}">Get started</a></div></section>
</main>`
}
