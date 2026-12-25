export function RepeatOptions({ value, onChange }) {
    return (
        <div className="form-group">
            <label className="form-label">重复</label>
            <div className="repeat-group">
                {[
                    { value: 'none', label: '一次性' },
                    { value: 'daily', label: '每日' },
                    { value: 'weekly', label: '每周' }
                ].map((opt) => (
                    <button
                        key={opt.value}
                        type="button"
                        className={`repeat-pill ${value === opt.value ? 'is-active' : ''}`}
                        onClick={() => onChange(opt.value)}
                    >
                        {opt.label}
                    </button>
                ))}
            </div>
        </div>
    )
}

export function WeekdayOptions({ label, selected, onSelect }) {
    return (
        <div className="form-group">
            <label className="form-label">{label}</label>
            <div className="repeat-group">
                {['日', '一', '二', '三', '四', '五', '六'].map((d, idx) => (
                    <button
                        key={d}
                        type="button"
                        className={`repeat-pill ${selected.includes(String(idx)) ? 'is-active' : ''}`}
                        onClick={() => onSelect(String(idx))}
                    >
                        周{d}
                    </button>
                ))}
            </div>
        </div>
    )
}
