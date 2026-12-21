// Launched only by backend.dashboard_check with an isolated server and disposable profile.
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const tmp = process.env.RF_TEST_DIR
assert(tmp && process.env.RF_TEST_PACKET && process.env.RF_TEST_PORT)

const chrome = spawn(process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
  '--headless=new', '--user-data-dir=' + tmp, '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--remote-debugging-pipe', 'about:blank',
], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })

// Chrome DevTools Protocol over private pipes, without a debug port.
let errors = 0, id = 0, buffer = '', sessionId
const pending = new Map()
chrome.stdio[4].setEncoding('utf8')
chrome.stdio[4].on('data', data => {
  buffer += data
  let end
  while ((end = buffer.indexOf('\0')) >= 0) {
    const msg = JSON.parse(buffer.slice(0, end))
    buffer = buffer.slice(end + 1)
    if (msg.id) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
    const p = msg.params
    if (msg.method === 'Runtime.exceptionThrown' ||
        (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') ||
        (msg.method === 'Log.entryAdded' && p.entry.level === 'error')) {
      console.error('Page error', msg.method, p.entry?.text || p.exceptionDetails?.text || p.args?.[0]?.value)
      errors++
    }
  }
})

function call(method, params = {}) {
  return new Promise((resolve, reject) => {
    pending.set(++id, msg => msg.error ? reject(Error(msg.error.message)) : resolve(msg.result))
    chrome.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0')
  })
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const timer = setTimeout(() => { chrome.kill(); process.exit(1) }, 135000)
async function ev(expression) {
  const r = await call('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true})
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description)
  return r.result.value
}
async function until(expr) {
  for (let i = 0; i < 65; i++) {
    if (await ev(expr)) return
    await sleep(200)
  }
  throw Error('Timed out ' + expr)
}
const has = text => until('document.body?.innerText.toLowerCase().includes(' + JSON.stringify(text.toLowerCase()) + ')')
async function click(text) {
  await ev("[...document.querySelectorAll('button')].find(b=>b.innerText.toLowerCase().includes('" + text + "')&&!b.disabled).click()")
  await sleep(450)
}
async function change(selector, value) {
  await ev("(()=>{const el=document.querySelector('" + selector + "');" +
    "Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,'" + value + "');" +
    "el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})()")
  await sleep(300)
}

async function recordFixture() {
  await click('start recording')
  await until("[...document.querySelectorAll('button')].some(b=>b.innerText.includes('Assign Position')&&!b.disabled)")
  for (const [i, value] of ['SYNTHETIC', 1, 2, 1].entries()) {
    await change('form label:nth-child(' + (i+1) + ') input', value)
  }
  await click('assign position')
  await has('SYNTHETIC (')
  const sock = require('node:dgram').createSocket('udp4')
  sock.send(Buffer.from(process.env.RF_TEST_PACKET), Number(process.env.RF_TEST_PORT), '127.0.0.1', () => sock.close())
  await sleep(1200)
  await click('stop recording')
  await click('export csv')
}

async function check() {
  const {targetId} = await call('Target.createTarget', {url: 'about:blank'})
  sessionId = (await call('Target.attachToTarget', {targetId, flatten: true})).sessionId
  for (const domain of ['Runtime', 'Network', 'Log', 'Page']) await call(domain + '.enable')
  await call('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: path.join(tmp, 'downloads')})
  await call('Page.navigate', {url: 'http://127.0.0.1:18077/#/coverage'})
  await sleep(1800)
  await has('Simulation State: missing')
  for (const n of ['simulated.csv', 'simulation_paths.json', 'simulation_metadata.json']) {
    fs.copyFileSync(path.join(tmp, 'generated', n), path.join(tmp, n))
  }
  await click('refresh')
  await has('Spatial Coverage')
  const pages = {
    overview: 'RF Coverage Preview', coverage: 'Spatial Coverage', propagation: 'Ray Inspector',
    telemetry: 'Live Telemetry', measurements: 'Position Assignment',
    validation: 'Experimental Validation Unavailable', configuration: 'Scene & Radio Parameters',
  }
  const plot = "document.querySelector('.js-plotly-plot')"
  for (const [width, height] of [[1920, 1080], [1366, 768]]) {
    await call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: false})
    for (const [page, marker] of Object.entries(pages)) {
      await ev("location.hash='#/" + page + "'")
      await has(marker)
      await sleep(page === 'propagation' ? 2500 : 800)
      const dims = await ev("[innerWidth,innerHeight,document.documentElement.scrollWidth," +
        "...[...document.querySelectorAll('.js-plotly-plot')].map(p=>[p.clientWidth,p.clientHeight])]")
      console.log(page, dims)
      assert.equal(dims[0], width)
      assert.equal(dims[1], height)
      assert.ok(dims[2] <= width)
      assert.ok(dims.slice(3).every(([w,h]) => w > 0 && h > 0))
      if (page === 'coverage') {
        await click('path loss')
        await until(plot + ".data[0].name==='Path Loss'")
        await change('input[type=range]', -50)
        await until("document.querySelector('input[type=number]').value==='-50'")
        await click('zoom')
        await until(plot + ".layout.dragmode==='zoom'")
        await click('pan')
        await click('reset view')
        if (width === 1920) await click('export csv')
      }
      if (page === 'propagation') {
        await until(plot + ".querySelector('canvas')!==null")
        await change('select', 2)
        await ev("document.querySelectorAll('tr[style*=cursor]')[1].click()")
        await has('Path #2 of')
        await click('2d plan')
        await until(plot + ".layout.shapes?.length>0")
      }
      if (page === 'validation') await has('Experimental Validation Unavailable')
      if (page === 'measurements' && width === 1920) await recordFixture()
    }
  }
  assert.ok(fs.readFileSync(path.join(tmp, 'simulated.csv')).equals(
    fs.readFileSync(path.join(tmp, 'downloads', 'simulated.csv'))))
  await ev("location.hash='#/telemetry'")
  await has('Device Stale')
  assert.equal(errors, 0)
  await call('Network.setBlockedURLs', {urls: ['*api/*']})
  await has('Backend Unavailable')
  await call('Network.setBlockedURLs', {urls: []})
  await until("!document.body.innerText.includes('Backend Unavailable')")
  await has('Device Stale')
  console.log('Stale, blocked API and recovery passed. Page errors including outage:', errors)
  await call('Browser.close')
  clearTimeout(timer)
}
check().catch(error => { console.error(error); chrome.kill(); process.exit(1) })
