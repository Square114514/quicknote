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

it.each([30,300])('按时排空 %d 秒合成 PCM 采样，检查字节总数', seconds=>{
  const queue = frameBuffer()
  let count = 0
  for (let remaining = seconds*32000; remaining > 0; remaining -= 8192) {
    queue.push(new Uint8Array(Math.min(remaining,8192)))
    let frame
    while ((frame=queue.next())) count+=frame.byteLength
  }
  count += queue.next(true)?.byteLength || 0
  expect(count).toBe(seconds*32000)
})
