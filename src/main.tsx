import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import AppErrorBoundary from './components/AppErrorBoundary'
import '@fontsource/pacifico/cyrillic.css'
import '@fontsource/pacifico/latin.css'
import './index.css'
import { initAnalytics } from './lib/analytics'

initAnalytics(import.meta.env.VITE_POSTHOG_KEY)

createRoot(document.getElementById("root")!).render(<AppErrorBoundary><App /></AppErrorBoundary>);
