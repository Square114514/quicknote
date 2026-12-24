import { lazy, Suspense, useSyncExternalStore } from 'react'
import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
const Login = lazy(() => import('./pages/Login'))
const Home = lazy(() => import('./pages/Home'))
const Notes = lazy(() => import('./pages/Notes'))
const NoteDetail = lazy(() => import('./pages/NoteDetail'))
const Schedule = lazy(() => import('./pages/Schedule'))
const Profile = lazy(() => import('./pages/Profile'))
const AI = lazy(() => import('./pages/AI'))
const Trash = lazy(() => import('./pages/Trash'))
const ShareView = lazy(() => import('./pages/ShareView'))
import BottomNav from './components/BottomNav'
import { isLoggedIn } from './api'
import './index.css'

function ProtectedRoute({ children }) {
  if (!isLoggedIn()) return <Navigate to="/login" replace />
  return children
}

const wide = window.matchMedia('(min-width: 1050px)')
function subscribe(listener) {
  wide.addEventListener('change', listener)
  return () => wide.removeEventListener('change', listener)
}

function AppLayout() {
  const desktop = useSyncExternalStore(subscribe, () => wide.matches)
  const location = useLocation()
  // 笔记详情页隐藏底部导航
  const isNoteDetail = /^\/notes\/\d+/.test(location.pathname)
  return (
    <div className="app-container">
      {desktop && isNoteDetail && <aside className="note-browser"><Notes /></aside>}
      <div className={`app-content ${isNoteDetail ? 'no-bottom-nav' : ''}`}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/notes" element={<Notes />} />
          <Route path="/notes/:id" element={<NoteDetail />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/ai" element={<AI />} />
          <Route path="/trash" element={<Trash />} />
          <Route path="/profile" element={<Profile />} />
        </Routes>
      </div>
      {(desktop || !isNoteDetail) && <BottomNav />}
    </div>
  )
}

export default function App() {
  return (
    <HashRouter>
      <Suspense fallback={<div className="loading" role="status">正在加载…</div>}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/share" element={<ShareView />} />
        <Route path="/import" element={<ShareView />} />
        <Route path="/*" element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        } />
      </Routes>
      </Suspense>
    </HashRouter>
  )
}
