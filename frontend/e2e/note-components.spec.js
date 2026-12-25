import { Buffer } from 'node:buffer'
import { test, expect } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('token', 'mock-session')
    localStorage.setItem('user', JSON.stringify({ id: 1, upload_enabled: 1 }))
  })
  const note = { id: 1, revision: 1, title: '组件测试', content: '当前内容' }
  await page.route('**/api/**', route => route.fulfill({ json: { code: 200, data: [], hasMore: false } }))
  await page.route('**/api/notes/1', route => route.fulfill({ json: { code: 200, data: note } }))
})

test('导出菜单、版本对比与取消删除不影响正文', async ({ page }) => {
  await page.route('**/api/notes/1/versions', route => route.fulfill({
    json: { code: 200, data: [{ id: 1, version_number: 1, content: '历史内容' }] },
  }))
  await page.goto('/#/notes/1')
  const header = page.locator('.note-detail-header')
  const menu = header.getByRole('button', { name: '⬇️ 导出' })
  await menu.click()
  await expect(header.getByText('导出成 PDF')).toBeVisible()
  await menu.click()
  await header.getByText('历史版本').click()
  await page.getByText('预览与对比').click()
  await expect(page.locator('.note-history-panel pre')).toHaveText(['历史内容', '当前内容'])
  await page.getByLabel('关闭历史版本').click()
  await header.getByLabel('删除笔记').click()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.getByText('确定删除这条笔记？')).toHaveCount(0)
  await expect(page.locator('.note-detail textarea').first()).toHaveValue('当前内容')
})

test('上传图片后切换画廊，删除一张后使用单图预览', async ({ page }) => {
  const images = [1, 2].map(id => ({ id, original_name: id + '.png', category: 'image' }))
  await page.route('**/api/attachments/upload-multiple', route => route.fulfill({ json: { code: 200, data: images } }))
  await page.route('**/api/attachments/file/*', route => route.fulfill({
    contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>',
  }))
  await page.goto('/#/notes/1')
  await expect(page.getByText('暂无附件，点击上方按钮添加')).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '🖼️ 图片' }).click()
  await (await chooser).setFiles(images.map(image => ({
    name: image.original_name, mimeType: 'image/png', buffer: Buffer.from('mock'),
  })))
  await page.getByText('点击预览').last().click()
  await expect(page.getByText('2 / 2')).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByText('1 / 2')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByLabel('删除附件 2.png').click()
  await page.getByRole('button', { name: '删除', exact: true }).click()
  await expect(page.getByText('点击预览')).toHaveCount(1)
  await page.getByText('点击预览').click()
  await expect(page.getByAltText('预览')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByAltText('预览')).toHaveCount(0)
})
