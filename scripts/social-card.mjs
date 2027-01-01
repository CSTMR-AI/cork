// Generate the optional 2:1 repository preview with the same local type
// and original artwork as the documentation, without a network request.
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const font = name=>readFileSync('node_modules/@fontsource-variable/'+name+'/files/'+name+'-latin-wght-normal.woff2').toString('base64')
const artwork = name=>'data:image/svg+xml;base64,'+readFileSync('assets/'+name+'.svg').toString('base64')
const browser = await chromium.launch({executablePath:process.env.CHROMIUM})
try {
  const page = await browser.newPage({viewport:{width:1280,height:640},offline:true})
  await page.setContent(`<!doctype html><html lang="en"><head><title>Cork</title><style>
  @font-face{font-family:Bricolage;src:url(data:font/woff2;base64,${font('bricolage-grotesque')}) format("woff2");font-weight:200 800}
  @font-face{font-family:DM;src:url(data:font/woff2;base64,${font('dm-sans')}) format("woff2");font-weight:100 1000}
  body{background:#fffcf6;color:#202021;font-family:Bricolage;margin:0;box-sizing:border-box;padding:73px 75px}
  .logo{display:flex;font-weight:800;gap:8px;align-items:center;font-size:55px;letter-spacing:-3px;line-height:1}
  .logo img{height:65px;transform:translateY(3px)}
  h1{font-size:78px;letter-spacing:-3.8px;line-height:1.02;font-weight:770;margin:64px 0 0}
  span{position:relative}
  i{color:#ff5c2b;font-style:normal}
  svg{fill:#ff5c2b;position:absolute;width:95%;bottom:-9px;left:0;height:22px}
  .runner{position:absolute;top:118px;right:57px;width:522px;transform:rotate(-3deg)}
  p{font:520 27px/1.42 DM;letter-spacing:-.6px;width:670px;color:#3f3d39;margin-top:48px}
  </style></head>
  <body><div class="logo"><img src="${artwork('mark')}" alt="">cork</div>
  <h1>Architecture is<br><span>part of the program<i>.</i><svg viewBox="0 0 530 31" preserveAspectRatio="none"><path d="M4 21Q229 -6 519 12L524 19Q301 8 15 29Z"/><path d="M45 25Q272 1 480 23Q236 11 46 30Z"/></svg></span></h1>
  <p>A typed language that compiles to JavaScript.<br>Architecture is part of the program. The compiler checks it.</p>
  <img class="runner" src="${artwork('cork')}" alt=""></body></html>`)
  await page.evaluate(()=>document.fonts.ready)
  await page.screenshot({path:'assets/social-preview.png'})
} finally { await browser.close() }
