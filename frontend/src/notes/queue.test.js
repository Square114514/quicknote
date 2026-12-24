import { expect, it, vi } from 'vitest'
import { saveQueue } from './queue'

it('串行提交，保留最后输入，即使用户改回初始值', async () => {
  let release
  const wait = new Promise(r => { release = r })
  const send = vi.fn(async row => { await wait; return { ...row, revision: row.revision + 1 } })
  const q = saveQueue({ revision: 0, content: 'A' }, send, vi.fn(), vi.fn())
  q.edit({ content: 'B' })
  const first = q.flush()
  q.edit({ content: 'C' })
  q.edit({ content: 'A' })
  expect(q.flush()).toBe(first)
  expect(send).toHaveBeenCalledTimes(1)
  release()
  expect(await first).toEqual({ revision: 2, content: 'A' })
  expect(send.mock.calls[1][0]).toEqual({ revision: 1, content: 'A' })
})

it('冲突后阻止自动覆盖，明确选择后基于新版本重试', async () => {
  const send = vi.fn().mockRejectedValueOnce({ response: { status: 409, data: { data: { revision: 3 } } } })
    .mockResolvedValue({ revision: 4, content: '新' })
  const persist = vi.fn()
  const q = saveQueue({ revision: 1 }, send, persist, vi.fn())
  q.edit({ content: '新' })
  expect(await q.flush()).toBeNull()
  expect(await q.flush()).toBeNull()
  expect(persist).not.toHaveBeenCalledWith(null)
  await q.resolve(true)
  expect(send).toHaveBeenLastCalledWith({ revision: 3, content: '新' })
})
