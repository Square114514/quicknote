import { chromium, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import process from 'node:process'

process.env.NODE_ENV = 'test'
const require = createRequire(import.meta.url)
const config = require('../../backend/config')
const app = require('../../backend/server')
const server = app.listen(0,'127.0.0.1')
await once(server,'listening')
const baseURL = 'http://127.0.0.1:'+server.address().port
config.origins.push(baseURL)
const browser = await chromium.launch()
try {
  const page = await browser.newPage({baseURL,viewport:{width:1280,height:800}})
  const {data} = await (await page.request.post('/api/auth/register',{
    data:{username:'benchmark',password:randomUUID()}
  })).json()
  const headers = {Authorization:'Bearer '+data.token}
  const created = await page.request.post('/api/notes',{headers,data:{title:'离线草稿',content:'初稿'}})
  const id = (await created.json()).data.id
  await page.addInitScript(({token,user})=>{
    localStorage.setItem('token',token)
    localStorage.setItem('user',JSON.stringify(user))
  },data)
  let writes = 0
  const searches = []
  page.on('request',req=>{
    const url = new URL(req.url())
    if (req.method()==='PUT' && url.pathname==='/api/notes/'+id) writes++
    if (url.pathname==='/api/notes' && url.searchParams.get('search')) searches.push(url.searchParams.get('search'))
  })
  await page.goto('/#/notes/'+id)
  const editor = page.locator('.note-content-area')
  await expect(editor).toHaveValue('初稿')
  for (const size of [10000,50000]) {
    const samples = []
    writes = 0
    for (let n=0;n<5;n++) {
      await editor.fill('字'.repeat(size-1))
      const ms = await editor.evaluate((el,n)=>new Promise(resolve=>{
        el.addEventListener('input',()=>{
          const start = performance.now()
          requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now()-start)))
        },{once:true})
        el.focus()
        el.setSelectionRange(el.value.length,el.value.length)
        document.execCommand('insertText',false,String(n))
      }),n)
      samples.push(ms)
      await expect(page.locator('.note-save-status')).toHaveText('已保存')
      const stored = await (await page.request.get('/api/notes/'+id,{headers})).json()
      expect(stored.data.content==='字'.repeat(size-1)+n).toBe(true)
    }
    console.log(size,'chars',samples.sort((a,b)=>a-b)[2].toFixed(2),'ms median',writes,'writes')
    expect(writes).toBe(5)
  }
  const input = page.getByPlaceholder('搜索笔记...')
  await input.dispatchEvent('compositionstart')
  for (const phrase of ['离','离线','离线草','离线草稿']) await input.fill(phrase)
  await input.dispatchEvent('compositionend')
  await expect.poll(()=>searches.length).toBe(1)
  await expect(page.locator('.note-card-title').first()).toHaveText('离线草稿')
  expect(searches).toEqual(['离线草稿'])
  console.log('IME search',searches.length)
} finally {
  await browser.close()
  server.close()
}
