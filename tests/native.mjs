// Isolated macOS shell smoke test. Only the copy in a temporary directory is modified.
// Its connector is replaced with an in-memory venue before any dialogs are driven.
import { cpSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const temp = mkdtempSync(join(tmpdir(), 'gsa-shell-'))
const app = join(temp, 'Fixture.app'),
  res = app + '/Contents/Resources/',
  exe = app + '/Contents/MacOS/GSA'
try {
  cpSync('dist/GSA.app', app, { recursive: true })
  const plist = app + '/Contents/Info.plist'
  writeFileSync(plist, readFileSync(plist, 'utf8').replace('com.ryfinance.gsa', 'com.ryfinance.gsa.fixture'))
  let server = readFileSync(res + 'server.mjs', 'utf8')
  const start = server.indexOf('const desk = new TradingDesk('),
    end = server.indexOf('const heartbeat =', start)
  assert(start > 0 && end > start)
  server =
    server.slice(0, start) +
    `
globalThis.fetch=async()=>{throw Error('network disabled')}
const orders=[]
const desk = new TradingDesk(store.db,async route=>{
 if(route!=='Alpaca Paper')throw Error('fixture only')
 return {route,async snapshot(){return {account:'TEST-FIXTURE',equity:10000,available:10000,turnover:0,positions:[],orders}},
 async quote(){return {bid:99.98,ask:100,at:Date.now(),open:true,instrument:'FIXTURE',source:'fixture'}},
 async send(ticket,ref){orders.push({...ticket,id:'fixture',ref,status:'new',filled:0,average:0,working:true,canCancel:true})},
 async cancel(){orders[0].status='canceled';orders[0].working=false},close(){}}
})
` +
    server.slice(end)
  writeFileSync(res + 'server.mjs', server)
  writeFileSync(
    res + 'app.js',
    `
;(async()=>{
const send=async(kind,extra={})=>{
 const reply=await window.webkit.messageHandlers.trading.postMessage({kind,...extra})
 if(reply.error||reply.nonce)throw Error(reply.error||'exposed approval')
 return reply.view
}
try{
 await send('commit',{nonce:'forged'})
 throw Error('accepted forged approval')
}catch(e){if(!String(e).includes('Unavailable'))throw e}
await send('connect',{route:'Alpaca Paper'})
await send('arm',{limits:{symbols:'ABC',order:300,position:500,daily:1000,loss:30}})
const result=await send('preview',{ticket:{symbol:'ABC',price:100,qty:2,side:'buy',tif:'IOC'}})
if(result.snapshot.orders[0].status!=='new')throw Error('missing order')
await send('stop')
const stopped=await send('cancel',{orderId:'fixture'})
if(!stopped.stopped||stopped.limits||stopped.snapshot.orders[0].status!=='canceled')throw Error('stop failed')
await send('disconnect')
document.title='PASS'
})().catch(e=>document.title='FAIL '+e)
`,
  )
  let swift = readFileSync('desktop/main.swift', 'utf8')
    .replaceAll('8876', '18896')
    .replace(
      'let view=WKWebView(frame:',
      'config.websiteDataStore = .nonPersistent();let view=WKWebView(frame:',
    )
    .replace(
      'if alert.runModal() == .alertSecondButtonReturn {',
      'NSLog("fixture review");RunLoop.main.add(Timer(timeInterval:0.15,repeats:false){_ in alert.buttons[1].performClick(nil)},forMode:.modalPanel); if alert.runModal() == .alertSecondButtonReturn {',
    )
    .replace(
      'guard alert.runModal() == .alertFirstButtonReturn else',
      'NSLog("fixture connect");RunLoop.main.add(Timer(timeInterval:0.15,repeats:false){_ in alert.buttons[0].performClick(nil)},forMode:.modalPanel); guard alert.runModal() == .alertFirstButtonReturn else',
    )
    .replace(
      'view.load(URLRequest(url:root))',
      `view.load(URLRequest(url:root))
 Timer.scheduledTimer(withTimeInterval:0.2,repeats:true){ timer in
 NSLog("fixture title "+(view.title ?? ""));if let t=view.title, t.hasPrefix("PASS") || t.hasPrefix("FAIL"){
 print(t);self.ready=false;self.service?.terminate();exit(t=="PASS" ? 0:1)
 }
 }`,
    )
  writeFileSync(temp + '/main.swift', swift)
  execFileSync('swiftc', [temp + '/main.swift', '-o', exe])
  execFileSync('codesign', ['--force', '--sign', '-', app])
  const output = execFileSync(exe, [], {
    env: { ...process.env, GSA_HOME: temp },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 11000,
    killSignal: 'SIGKILL',
  }).toString()
  assert.match(output, /PASS/)
  console.log(
    'PASS native broker pipe, blocked forged approval, session, submit, halt, cancellation and disconnect with isolated fixture',
  )
} finally {
  rmSync(temp, { force: true, recursive: true })
}
