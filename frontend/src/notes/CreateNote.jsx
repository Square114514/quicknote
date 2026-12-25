import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api'
import TemplatePicker from './TemplatePicker'

export default function CreateNote({ categories }) {
    const [step, setStep] = useState(null)
    const [template, setTemplate] = useState(null)

    function selectTemplate(value) {
        if (value) api.post(`/notes/templates/${value.id}/use`).catch(() => {})
        setTemplate(value)
        setStep('edit')
    }

    return (
        <>
            <button className="fab" aria-label="新建笔记" onClick={() => setStep('pick')}>+</button>
            {step === 'pick' && <TemplatePicker onSelect={selectTemplate} onClose={() => setStep(null)} />}
            {step === 'edit' && (
                <NoteForm template={template} categories={categories} onClose={() => setStep(null)} />
            )}
        </>
    )
}

function NoteForm({ template, categories, onClose }) {
    const navigate = useNavigate()
    const [newTitle, setNewTitle] = useState(template?.name ?? '')
    const [newContent, setNewContent] = useState(template?.content ?? '')
    const [newCategory, setNewCategory] = useState(template?.category || '未分类')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')

    async function createNote() {
        if (saving || (!newTitle && !newContent)) return
        setSaving(true)
        setError('')
        try {
            const res = await api.post('/notes', {
                title: newTitle || '无标题',
                content: newContent,
                category: newCategory || '未分类'
            })
            if (res.code !== 200) throw Error(res.message)
            onClose()
            navigate(`/notes/${res.data.id}`)
        } catch {
            setSaving(false)
            setError('创建失败，请重试')
        }
    }

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-box" onClick={e => e.stopPropagation()}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <h3 className="modal-title" style={{ margin: 0 }}>
                        {template ? '基于模板创建' : '新建笔记'}
                    </h3>
                    <button className="modal-close" onClick={onClose}>×</button>
                </div>
                <div className="form-group">
                    <label className="form-label">标题</label>
                    <input className="form-input" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="笔记标题" />
                </div>
                <div className="form-group">
                    <label className="form-label">分类</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {categories.map(c => (
                            <button key={c} type="button"
                                onClick={() => setNewCategory(c)}
                                style={{
                                    padding: '6px 12px', borderRadius: 16,
                                    border: 'none', fontSize: 12,
                                    background: newCategory === c ? 'var(--primary)' : 'var(--bg-secondary)',
                                    color: newCategory === c ? '#fff' : 'var(--text-secondary)',
                                    cursor: 'pointer', fontFamily: 'inherit',
                                    transition: 'all 0.2s ease'
                                }}>{c}</button>
                        ))}
                    </div>
                </div>
                <div className="form-group">
                    <label className="form-label">内容</label>
                    <textarea className="form-input" rows={6} value={newContent} onChange={e => setNewContent(e.target.value)} placeholder="输入笔记内容..." style={{ resize: 'vertical', minHeight: 140 }} />
                </div>
                {error && <p role="alert">{error}</p>}
                <button className="btn btn-primary" disabled={saving} onClick={createNote}>创建笔记</button>
            </div>
        </div>
    )
}
