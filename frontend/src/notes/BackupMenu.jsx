import { backupSchema } from '../notes/contracts'
import {useState, useEffect, useRef} from 'react'
import api from '../api'

export default function BackupMenu() {
  const [restoring, setRestoring] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  const handleBackup = async () => {
    try {
      const token = localStorage.getItem('token')
      const res = await fetch(`${api.defaults.baseURL}/notes/backup/all`, {
        method: 'GET',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })

      if (!res.ok) {
        throw new Error('下载失败')
      }

      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `notes_backup_${Date.now()}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)

      alert('备份成功！文件已下载')
    } catch {
      alert('备份失败：请先登录后重试')
    } finally {
      setMenuOpen(false)
    }
  }

  const handleRestore = async (e) => {
    const file = e.target.files[0]
    if (!file) return


    try {
      setRestoring(true)
      const parsed = backupSchema.safeParse(JSON.parse(await file.text()))
      if (!parsed.success) throw Error('不支持的备份格式或版本')
      const backupData = parsed.data
      const url = '/notes/backup/restore'
      const preview = await api.post(url, { backupData, preview: true })
      if (!preview.data.count) return alert(preview.message)
      if (!window.confirm(preview.message + '\n仅恢复笔记，不含附件及历史版本。确认导入？')) return
      const result = await api.post(url, { backupData })
      alert(result.message)
      window.location.reload()
    } catch (error) {
      alert(error instanceof SyntaxError ? '文件格式错误' : error.message)
    } finally {
      setRestoring(false)
      setMenuOpen(false)
      e.target.value = ''
    }
  }

  return (
    <div ref={menuRef} style={{ position: 'relative' }}>
      {/* 紫色三点按钮 */}
      <button
        type="button"
        onClick={() => setMenuOpen(!menuOpen)}
        disabled={restoring}
        className="backup-menu-trigger"
      >
        ⋮
      </button>

      {/* 下拉菜单 */}
      {menuOpen && (
        <div className="backup-menu-panel">
          <button type="button" className="backup-menu-item" onClick={handleBackup}>
            🔐 备份全部笔记
          </button>
          <div className="backup-menu-sep" />
          <label className="backup-menu-item">
            {restoring ? '♻️ 恢复中...' : '♻️ 从备份恢复'}
            <input
              type="file"
              accept=".json"
              onChange={handleRestore}
              style={{ display: 'none' }}
              disabled={restoring}
            />
          </label>
        </div>
      )}
    </div>
  )
}
