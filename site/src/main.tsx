import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import type { SiteData } from './week'

// Fonts live as separate files in fonts/ beside the page (needed for public sharing).
const f = document.createElement('style')
f.textContent = "@font-face{font-family:'Shrikhand';src:url('/fonts/shrikhand.woff2') format('woff2');font-display:swap}" +
  "@font-face{font-family:'Bricolage';src:url('/fonts/bricolage.woff2') format('woff2');font-weight:200 800;font-display:swap}"
document.head.appendChild(f)

// This week's drop comes inside the page. If it's missing, ask once more, then carry on without it.
async function load(): Promise<SiteData | null> {
  try { const el = document.getElementById('gc-data'); if (el?.textContent) return JSON.parse(el.textContent) } catch { /* ask the server instead */ }
  try { const r = await fetch('/api/site', { signal: AbortSignal.timeout(5000) }); if (r.ok) return await r.json() } catch { /* offline: show the basics */ }
  return null
}

load().then(async (data) => {
  window.__gc = data
  const [{ default: App }, { isProdSite }] = await Promise.all([import('./App'), import('./week')])
  // Test copies of the site stay out of Google. The real domain is unaffected.
  if (!isProdSite) document.head.append(Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex, nofollow' }))
  createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
  try { sessionStorage.removeItem('gc-reload') } catch { /* private mode */ }
}).catch(async (e) => {
  // The page's files couldn't load, usually because the site was updated a moment ago. Fetch fresh copies and reload once.
  console.error(e)
  let tried = false
  try { tried = !!sessionStorage.getItem('gc-reload'); sessionStorage.setItem('gc-reload', '1') } catch { tried = true }
  if (!tried) {
    const files = performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.includes('/assets/'))
    await Promise.allSettled(files.map((n) => fetch(n, { cache: 'reload' })))
    location.reload()
    return
  }
  const p = Object.assign(document.createElement('p'), { textContent: "The page didn't load. Refresh to try again, or text (816) 366-8318 to order." })
  p.style.cssText = 'padding:24px;font:18px/1.5 sans-serif'
  document.getElementById('root')!.replaceChildren(p)
})
