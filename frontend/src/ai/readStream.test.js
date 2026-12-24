import { expect, it } from 'vitest'
import { readStream } from './readStream'
const chunks = text => new ReadableStream({start(controller) {
  for (const byte of new TextEncoder().encode(text)) controller.enqueue(Uint8Array.of(byte))
  controller.close()
}})
it('逐字节切开中文、表情和 CRLF 边界', async () => {
  let result = ''
  await readStream(chunks(':keepalive\n\ndata: {"text":"你好📌"}\r\n\r\ndata: [DONE]\n\n'), text=>result+=text)
  expect(result).toBe('你好📌')
})
it.each(['data: {}\n\n','data: not-json\n\n','data: {"text":"部分"}\n\n'])('错误响应不可当作完成 %s', async input=>{
  await expect(readStream(chunks(input),()=>{})).rejects.toThrow()
})
