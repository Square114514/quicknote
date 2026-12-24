export async function readStream(body: ReadableStream<Uint8Array>, emit: (text:string)=>void) {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal:true })
  let buffer = ''
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) throw Error('连接中断')
      buffer += decoder.decode(value, {stream:true})
      const events = buffer.split(/\r?\n\r?\n/)
      buffer = events.pop()!
      for (const event of events) {
        const data = event.split(/\r?\n/).filter(line=>line.startsWith('data:'))
          .map(line=>line.slice(5).trimStart()).join('\n')
        if (!data) continue
        if (data.trim() === '[DONE]') return
        const part = JSON.parse(data)
        if (typeof part?.text !== 'string') throw Error('生成中断')
        emit(part.text)
      }
    }
  } finally {
    await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
}
