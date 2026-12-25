export function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer)
    let binary = ''
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i])
    }
    return btoa(binary)
}

// ====== Float32 -> Int16 PCM ======
export function float32ToInt16(float32Array) {
    const int16 = new Int16Array(float32Array.length)
    for (let i = 0; i < float32Array.length; i++) {
        const s = Math.max(-1, Math.min(1, float32Array[i]))
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF
    }
    return int16
}

// ====== 重采样 ======
export function downsample(buffer, fromRate, toRate) {
    if (fromRate === toRate) return buffer
    const ratio = fromRate / toRate
    const newLength = Math.round(buffer.length / ratio)
    const result = new Float32Array(newLength)
    for (let i = 0; i < newLength; i++) {
        result[i] = buffer[Math.min(Math.round(i * ratio), buffer.length - 1)]
    }
    return result
}

// ====== 解析 IAT 返回结果 ======
export function parseIATResult(resp) {
    if (resp.code !== 0) return null
    const data = resp.data
    if (!data || !data.result) return null
    const result = data.result
    let text = ''
    if (result.ws) {
        for (const ws of result.ws) {
            if (ws.cw) {
                for (const cw of ws.cw) {
                    text += cw.w
                }
            }
        }
    }
    return { sn: result.sn, text, ls: result.ls, status: data.status }
}

// ====== 发送音频帧到 WebSocket ======
export function sendAudioFrame(ws, audioBase64, status) {
    if (ws.readyState !== WebSocket.OPEN) return

    const frame = { data: { status, format: 'audio/L16;rate=16000', encoding: 'raw', audio: audioBase64 } }

    ws.send(JSON.stringify(frame))
}
