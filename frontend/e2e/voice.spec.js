import { test, expect } from '@playwright/test'

test('语音草稿保存失败可继续校对，重试成功后清空', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'mock-session')
    localStorage.setItem('user', JSON.stringify({ id: 7, voice_enabled: 1 }))
    sessionStorage.setItem('voice:/api:7', '模拟转写')
  })
  let attempts = 0
  await page.route('**/api/**', route => {
    const request = route.request()
    if (request.method() === 'POST' && request.url().endsWith('/notes')) {
      if (++attempts === 1) return route.abort()
      return route.fulfill({ json: { code: 200, data: { id: 1, ...request.postDataJSON() } } })
    }
    return route.fulfill({ json: { code: 200, data: [], hasMore: false } })
  })
  await page.goto('/#/')
  const draft = page.getByLabel('核对转写')
  const save = page.getByText('确认保存笔记')
  await expect(draft).toHaveValue('模拟转写')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('保存失败')
  await draft.fill('校对后')
  await save.click()
  await expect(page.getByText('打开原笔记')).toBeVisible()
  await expect(draft).toHaveCount(0)
  await expect(page.getByLabel('录音')).toBeEnabled()
  expect(await page.evaluate(() => sessionStorage.getItem('voice:/api:7'))).toBe('')
})
