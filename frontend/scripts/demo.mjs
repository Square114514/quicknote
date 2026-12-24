import { chromium, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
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
  const size = {width:1366,height:840}
  const output = resolve('demo-output')
  const context = await browser.newContext({baseURL,viewport:size,recordVideo:{dir:output,size}})
  const {data} = await (await context.request.post('/api/auth/register',{
    data:{username:'demo',nickname:'演示账号',password:randomUUID()}
  })).json()
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  await page.addInitScript(({user,token})=>{
    localStorage.setItem('user',JSON.stringify({...user,ai_enabled:1,voice_enabled:1}))
    localStorage.setItem('token',token)
    sessionStorage.setItem('voice:/api:'+user.id,'今天下午三点开前端组会，议题是离线草稿和版本回复。')
  },data)
  const today = new Date().toLocaleDateString('sv-SE')
  await page.route('**/api/ai/extract-schedules',route=>route.fulfill({json:{code:200,data:{suggestions:[
    {action:'create',title:'前端组会',start_time:today+' 15:00',confidence:0.96}
  ]}}}))
  await page.route('**/api/ai/chat',route=>route.fulfill({contentType:'text/event-stream',
    body:'data: {"text":"前端组会 · 15:00，讨论离线草稿与版本恢复，整理验收清单。"}\n\ndata: [DONE]\n\n'}))
  const click = label => page.getByText(label,{exact:true}).first().click()
  const pause = ms => page.waitForTimeout(ms)
  await page.goto('/')
  await page.getByLabel('核对转写').waitFor()
  const start = Date.now()
  let step = 0
  async function scene(title) {
    console.log(title)
    await page.evaluate(text=>{
      const el = document.getElementById('subtitle') || document.createElement('div')
      el.id='subtitle'
      el.style.cssText='position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:99999;pointer-events:none;padding:15px 26px;border-radius:16px;background:#191b36ee;color:white;font:20px sans-serif;white-space:nowrap;box-shadow:0 4px 20px #12153544'
      el.textContent=text+'     ·     模拟语音与 AI'
      document.body.appendChild(el)
    },title)
    await pause(process.env.DEMO_FAST ? 500 : Math.max(800, ++step * 5050 - (Date.now()-start)))
  }
  await scene('01   从一段会议转写开始')
  const transcript = page.getByLabel('核对转写')
  await transcript.fill('今天下午三点开前端组会，议题是离线草稿和版本恢复。')
  await scene('核对转写，修正识别错误后保存')
  await click('确认保存笔记')
  await scene('02   笔记已保存，接下来提取日程')
  await click('提取日程建议')
  await page.getByLabel('日程标题').scrollIntoViewIfNeeded()
  await scene('模型只生成草案，可以修改或移除')
  await page.getByLabel('日程标题').fill('前端组会 · 编辑器验收')
  await scene('确认标题、日期和时间')
  await click('确认执行')
  await page.getByText('已执行 1 项').waitFor()
  await scene('事务写入成功，可以撤销')
  await click('日程')
  await page.getByText('原笔记').waitFor()
  await scene('03   在日历查看新日程')
  await click('原笔记')
  const editor = page.locator('.note-content-area')
  await editor.waitFor()
  await scene('从日程返回原始会议记录')
  await editor.fill((await editor.inputValue())+'\n\n待办：整理验收清单。')
  await scene('04   保存完成后，查看版本历史')
  await expect(page.locator('.note-save-status')).toHaveText('已保存')
  await click('历史版本')
  await click('预览与对比')
  await scene('对照历史正文，恢复前自动保存快照')
  await page.getByLabel('关闭历史版本').click()
  await page.route('**/api/notes/*',route=>route.request().method()==='PUT'?route.abort():route.continue())
  await editor.fill((await editor.inputValue())+'\n补充：检查弱网环境下的编辑体验。')
  await page.getByText('重试保存').waitFor()
  await scene('05   模拟请求失败，保留未同步内容')
  await page.unroute('**/api/notes/*')
  await click('重试保存')
  await expect(page.locator('.note-save-status')).toHaveText('已保存')
  await scene('重试成功，服务器确认收到最后一次修改')
  await page.getByPlaceholder('提问、摘要或改写…').fill('请提炼一行会议摘要')
  await scene('06   让助手根据原文生成摘要')
  await click('发送')
  await click('对照原文')
  await scene('比较原文和生成结果，决定是否插入')
  await click('插入结果')
  await editor.scrollIntoViewIfNeeded()
  await scene('保留原文，只追加确认的内容')
  await click('AI')
  await page.getByPlaceholder(/关键词或简短问题/).fill('前端组会几点？')
  await scene('07   从个人笔记检索会议时间')
  await click('查找原文')
  const link = page.locator('blockquote').first()
  await link.waitFor()
  await scene('查看引用的标题和原文片段')
  await page.locator('a[href*="/notes/"]').first().click()
  await editor.waitFor()
  await scene('点击引用，定位原文')
  await page.evaluate(()=>document.documentElement.setAttribute('data-theme','dark'))
  await scene('08   深色主题与桌面并排编辑')
  await page.setViewportSize({width:390,height:800})
  await scene('窄屏编辑')
  await page.setViewportSize(size)
  await page.locator('.back-btn').click()
  await page.getByPlaceholder('搜索笔记...').fill('离线草稿')
  await scene('09   按关键词筛选笔记')
  await page.locator('.note-card-title').first().click()
  await editor.waitFor()
  await scene('QuickNote   ·   从会议记录到可追溯的日程')
  if (!process.env.DEMO_FAST) await pause(Math.max(0,119000-(Date.now()-start)))
  const video = page.video()
  await context.close()
  await video.saveAs(output+'/quicknote.webm')
  console.log(output+'/quicknote.webm')
} finally {
  await browser.close()
  server.close()
}
