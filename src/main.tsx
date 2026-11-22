import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import AppErrorBoundary from './components/AppErrorBoundary'
import '@fontsource/pacifico/cyrillic.css'
import '@fontsource/pacifico/latin.css'
import './index.css'

createRoot(document.getElementById("root")!).render(<AppErrorBoundary><App /></AppErrorBoundary>);
