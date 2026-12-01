import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './estilos.css'

registerSW({ immediate: true })

// Si se publicó una versión nueva mientras la app estaba abierta, los archivos de la versión
// anterior ya no existen y cargar una función (recorte, PDF…) falla. Se recarga una sola vez.
window.addEventListener('vite:preloadError', (e) => {
  const ultima = Number(sessionStorage.getItem('recarga-por-version') ?? 0)
  if (Date.now() - ultima < 60_000) return
  e.preventDefault()
  sessionStorage.setItem('recarga-por-version', String(Date.now()))
  location.reload()
})
// Las fuentes se usan también dentro de los lienzos (nombre en la base), así que se piden desde el inicio.
void document.fonts?.load('20px "Mochiy Pop One"')
void document.fonts?.load('20px "Zen Maru Gothic"')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
