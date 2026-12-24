import { useState, useEffect } from 'react'
import api from '../api'

export default function PrivateFile({ id, as: Element = 'img', thumbnail = false, ...props }) {
    const [resource, setResource] = useState(null)
    useEffect(() => {
        let active = true
        let blobUrl
        const controller = new AbortController()
        async function load() {
            try {
                let src
                if (Element === 'img') {
                    const blob = await api.get(`/attachments/${thumbnail ? 'thumbnail' : 'file'}/${id}`, {
                        responseType: 'blob', signal: controller.signal
                    })
                    if (!active) return
                    blobUrl = URL.createObjectURL(blob)
                    src = blobUrl
                } else {
                    const result = await api.post(`/attachments/ticket/${id}`)
                    src = `${api.defaults.baseURL}/attachments/file/${id}?ticket=${encodeURIComponent(result.data.ticket)}`
                }
                if (active) setResource({ id, src })
            } catch {
                if (active) setResource({ id, error: true })
            }
        }
        load()
        return () => {
            active = false
            controller.abort()
            if (blobUrl) URL.revokeObjectURL(blobUrl)
        }
    }, [id, Element, thumbnail])
    if (resource?.id !== id) return <span>加载中…</span>
    if (resource.error) return <span>预览不可用</span>
    return <Element {...props} src={resource.src} onError={() => setResource({ id, error: true })} />
}
