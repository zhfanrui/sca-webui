import { Routes, Route, Link, useLocation } from 'react-router-dom'
import Dashboard from './pages/Dashboard'
import WizardPage from './pages/WizardPage'
import ExplorerPage from './pages/ExplorerPage'
import { useProjectStore } from './stores/projectStore'

function App() {
  const location = useLocation()
  const { currentProject } = useProjectStore()

  return (
    <div className="app">
      <nav className="navbar">
        <h1>SCA WebUI</h1>
        <div>
          <Link to="/" className={location.pathname === '/' ? 'active' : ''}>
            Dashboard
          </Link>
          <Link
            to={currentProject ? `/wizard/${currentProject.id}` : '/wizard'}
            className={location.pathname.startsWith('/wizard') ? 'active' : ''}
          >
            Analysis Wizard
          </Link>
          <Link
            to={currentProject ? `/explorer/${currentProject.id}` : '/explorer'}
            className={location.pathname.startsWith('/explorer') ? 'active' : ''}
          >
            Explorer
          </Link>
        </div>
      </nav>
      <main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/wizard" element={<WizardPage />} />
          <Route path="/wizard/:projectId" element={<WizardPage />} />
          <Route path="/explorer" element={<ExplorerPage />} />
          <Route path="/explorer/:projectId" element={<ExplorerPage />} />
        </Routes>
      </main>
    </div>
  )
}

export default App
