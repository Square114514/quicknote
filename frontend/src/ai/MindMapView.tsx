import type { Branch } from './visuals'
// 思维导图渲染组件
export default function MindMapView({ data, level = 0 }: {data:Branch, level?:number}) {
    if (!data) return null
    const colors = ['#6C63FF', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6']
    const color = colors[level % colors.length]

    return (
        <div style={{ paddingLeft: level > 0 ? 16 : 0 }}>
            <div style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0'
            }}>
                {level > 0 && (
                    <div style={{
                        width: 8, height: 8, borderRadius: '50%', background: color,
                        flexShrink: 0
                    }} />
                )}
                <span style={{
                    fontSize: level === 0 ? 16 : level === 1 ? 14 : 13,
                    fontWeight: level <= 1 ? 600 : 400,
                    color: level === 0 ? 'var(--text-primary)' : level === 1 ? 'var(--text-primary)' : 'var(--text-secondary)'
                }}>
                    {data.title}
                </span>
            </div>
            {level === 0 && <div style={{ height: 1, background: `linear-gradient(90deg, ${color}, transparent)`, margin: '4px 0 8px' }} />}
            {data.children && data.children.map((child, i) => (
                <MindMapView key={i} data={child} level={level + 1} />
            ))}
        </div>
    )
}
