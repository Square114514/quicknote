import {useState, useEffect, useRef} from 'react'

const SORT_OPTIONS = [
    { value: 'updated_desc', label: '最近更新' },
    { value: 'updated_asc', label: '最早更新' },
    { value: 'created_desc', label: '最近创建' },
    { value: 'created_asc', label: '最早创建' },
    { value: 'title_asc', label: '标题 A→Z' },
    { value: 'title_desc', label: '标题 Z→A' },
]

export default function SortDropdown({ value, onChange }) {
    const [open, setOpen] = useState(false)
    const ref = useRef(null)
    const current = SORT_OPTIONS.find(o => o.value === value) || SORT_OPTIONS[0]

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (ref.current && !ref.current.contains(e.target)) setOpen(false)
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    return (
        <div ref={ref} className="notes-sort-dropdown">
            <button
                type="button"
                className="notes-sort-trigger"
                onClick={() => setOpen(v => !v)}
                aria-label="排序方式"
                aria-expanded={open}
                aria-haspopup="listbox"
            >
                <span>{current.label}</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>
            {open && (
                <ul className="notes-sort-panel" role="listbox" aria-label="排序方式">
                    {SORT_OPTIONS.map(opt => (
                        <li key={opt.value} role="option" aria-selected={opt.value === value}>
                            <button
                                type="button"
                                className={`notes-sort-option${opt.value === value ? ' is-active' : ''}`}
                                onClick={() => {
                                    onChange(opt.value)
                                    setOpen(false)
                                }}
                            >
                                {opt.label}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
