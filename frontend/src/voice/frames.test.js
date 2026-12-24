import { expect, it } from 'vitest'
import { frameBuffer } from './frames'
it('跨块拼帧，尾帧只发送一次，积压时停止', () => {
  const queue = frameBuffer()
  queue.push(new Uint8Array(900))
  queue.push(new Uint8Array(600))
  expect(queue.next()).toHaveLength(1280)
  expect(queue.next()).toBeUndefined()
  expect(queue.next(true)).toHaveLength(220)
  expect(queue.next(true)).toBeUndefined()
  expect(() => queue.push(new Uint8Array(1280*41))).toThrow()
})
