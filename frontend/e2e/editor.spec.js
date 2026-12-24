import { test, expect } from '@playwright/test'

test('登录、快速返回、断网恢复和冲突选择', async ({ page, request }) => {
  const username = crypto.randomUUID()
  const password = crypto.randomUUID()
  const response = await request.post('/api/auth/register', { data: { username, password } })
  const { data } = await response.json()
  const headers = { Authorization: 'Bearer ' + data.token }
  const note = await request.post('/api/notes', { headers, data: { title: '会议记录', content: '初稿' } })
  const path = '/notes/' + (await note.json()).data.id
  await page.goto('/#/login')
  await page.getByPlaceholder('输入用户名').fill(username)
  await page.getByPlaceholder('输入密码').fill(password)
  await page.locator('form button').click()
  await page.getByText('会议记录', { exact: true }).first().click()
  const editor = page.locator('textarea').first()
  await expect(editor).toHaveValue('初稿')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await expect(page.locator('.note-browser')).toHaveCount(page.viewportSize().width > 1050 ? 1 : 0)
  await editor.fill('最后一句')
  await page.waitForTimeout(300)
  await page.locator('.back-btn').click()
  await expect.poll(async () => (await (await request.get('/api' + path, { headers })).json()).data.content).toBe('最后一句')
  await page.goto('/#' + path)
  await expect(editor).toHaveValue('最后一句')
  await page.route('**/api' + path, route => route.request().method() === 'PUT' ? route.abort() : route.continue())
  await editor.fill('未同步草稿')
  await expect(page.getByText('重试保存')).toBeVisible()
  await page.reload()
  await expect(editor).toHaveValue('未同步草稿')
  await expect(page.getByText('重试保存')).toBeVisible()
  await request.put('/api' + path, { headers, data: { content: '另一页面' } })
  await page.unroute('**/api' + path)
  await page.getByText('重试保存').click()
  await page.getByText('保留本地并覆盖云端').click()
  await expect(page.locator('.note-save-status')).toHaveText('已保存')
  await page.reload()
  await expect(editor).toHaveValue('未同步草稿')
  const share = await request.post('/api/share/note/' + path.split('/').pop(), { headers })
  const code = (await share.json()).data.code
  await page.goto('/#/share?code=' + code)
  await page.getByText('保存到我的笔记').click()
  await expect(editor).toHaveValue('未同步草稿')
  expect(page.url().endsWith(path)).toBe(false)
})

test('模拟提取，取消不写入，确认可追溯并可撤销', async ({page, request}) => {
  const response = await request.post('/api/auth/register', { data: { username:crypto.randomUUID(),password:crypto.randomUUID() } })
  const {data} = await response.json()
  const headers = { Authorization:'Bearer ' + data.token }
  const created = await request.post('/api/notes',{headers,data:{title:'会议',content:'明早八点组会'}})
  const id = (await created.json()).data.id
  await page.addInitScript(session => {
    localStorage.setItem('token',session.token)
    localStorage.setItem('user',JSON.stringify({...session.user,ai_enabled:1}))
  },data)
  await page.route('**/api/ai/extract-schedules', route => route.fulfill({json:{code:200,data:{suggestions:[
    { action:'create',title:'组会',start_time:'2027-01-01 08:00',confidence:0.95 },
  ]}}}))
  const list = async () => (await (await request.get('/api/schedules',{headers})).json()).data
  await page.goto('/#/notes/'+id)
  await page.getByText('提取日程建议').click()
  await page.locator('.schedule-review').getByText('取消').click()
  expect(await list()).toEqual([])
  await page.getByText('提取日程建议').click()
  await page.getByLabel('日程标题').fill('每周组会')
  await page.getByText('确认执行').click()
  await expect(page.getByText('已执行 1 项')).toBeVisible()
  expect(await list()).toMatchObject([{note_id:id,title:'每周组会'}])
  await page.getByText('撤销本次执行').click()
  await expect(page.getByText('已撤销 1 项')).toBeVisible()
  expect(await list()).toEqual([])
  await page.route('**/api/ai/chat', route => route.fulfill({
    contentType:'text/event-stream',body:'data: {"text":"会议摘要"}\n\ndata: [DONE]\n\n'
  }))
  await page.getByPlaceholder('提问、摘要或改写…').fill('生成摘要')
  await page.getByText('发送',{exact:true}).click()
  await expect(page.getByText('替换全文')).toBeVisible()
  await page.locator('.note-content-area').fill('已手动更新')
  await expect(page.getByText('原文已改变，无法直接应用')).toBeVisible()
})

test('完全离线刷新编辑器，只缓存公开外壳，联网后提交', async ({page,context,request}) => {
  const response = await request.post('/api/auth/register', { data: { username:crypto.randomUUID(),password:crypto.randomUUID() } })
  const {data} = await response.json()
  const headers = { Authorization:'Bearer ' + data.token }
  const created = await request.post('/api/notes',{headers,data:{title:'离线测试',content:'初稿'}})
  const id = (await created.json()).data.id
  await page.addInitScript(session => {
    localStorage.setItem('token',session.token)
    localStorage.setItem('user',JSON.stringify(session.user))
  },data)
  await page.goto('/#/notes/'+id)
  const text = page.locator('.note-content-area')
  await expect(text).toHaveValue('初稿')
  await page.evaluate(async()=>{await navigator.serviceWorker.ready})
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await text.fill('离线输入')
  await expect(page.getByText('离线待同步')).toBeVisible()
  await page.reload()
  await expect(text).toHaveValue('离线输入')
  const urls = await page.evaluate(async()=>{
    const keys = await caches.keys()
    return (await Promise.all(keys.map(async key=>(await caches.open(key)).keys()))).flat().map(r=>r.url)
  })
  expect(urls.some(url=>url.includes('/api/'))).toBe(false)
  await context.setOffline(false)
  await expect(page.locator('.note-save-status')).toHaveText('已保存')
  expect((await (await request.get('/api/notes/'+id,{headers})).json()).data.content).toBe('离线输入')
})

test('请求仍在途中切回编辑器，继续输入不发生自冲突', async ({page,request})=>{
  const account = await request.post('/api/auth/register',{data:{username:crypto.randomUUID(),password:crypto.randomUUID()}})
  const { data } = await account.json()
  const headers = {Authorization:'Bearer '+data.token}
  const result = await request.post('/api/notes',{headers,data:{title:'慢请求',content:'起点'}})
  const id = (await result.json()).data.id
  await page.addInitScript(session=>{
    localStorage.setItem('token',session.token)
    localStorage.setItem('user',JSON.stringify(session.user))
  },data)
  let release
  const gate = new Promise(resolve=>{release=resolve})
  let sent = 0
  await page.route('**/api/notes/'+id,async route=>{
    if(route.request().method()==='PUT') { sent++; await gate }
    await route.continue()
  })
  await page.goto('/#/notes/'+id)
  const text = page.locator('.note-content-area')
  await text.fill('第一句')
  await page.locator('.back-btn').click()
  await page.locator('.note-card-title').first().click()
  await expect(text).toHaveValue('第一句')
  await text.fill('第一句和第二句')
  release()
  await expect(page.locator('.note-save-status')).toHaveText('已保存')
  expect(sent).toBe(2)
  await page.reload()
  await expect(text).toHaveValue('第一句和第二句')
})
