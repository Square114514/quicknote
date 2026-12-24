// 16 kHz 单声道 16 位 PCM，每帧 40 ms，跨回调保留不足一帧的采样。
export function frameBuffer() {
  const frames: Uint8Array[] = []
  let tail = new Uint8Array(0)
  return {
    push(data: Uint8Array) {
      const bytes = new Uint8Array(tail.length + data.length)
      bytes.set(tail)
      bytes.set(data, tail.length)
      let offset = 0
      while (offset + 1280 <= bytes.length) {
        if (frames.length >= 40) throw Error('音频积压，请检查网络')
        frames.push(bytes.slice(offset, offset + 1280))
        offset += 1280
      }
      tail = bytes.slice(offset)
    },
    next(final = false) {
      if (frames.length) return frames.shift()
      if (final && tail.length) {
        const frame = tail
        tail = new Uint8Array(0)
        return frame
      }
    },
  }
}
