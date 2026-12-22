import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

// Fonts live as separate files in fonts/ beside the page (needed for public sharing).
const f = document.createElement('style')
f.textContent = "@font-face{font-family:'Shrikhand';src:url('/fonts/shrikhand.woff2') format('woff2');font-display:swap}" +
  "@font-face{font-family:'Bricolage';src:url('/fonts/bricolage.woff2') format('woff2');font-weight:200 800;font-display:swap}"
document.head.appendChild(f)
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Test copies of the site stay out of Google. The real domain is unaffected.
import { isProdSite } from './week'
if (!isProdSite) document.head.append(Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex, nofollow' }))
