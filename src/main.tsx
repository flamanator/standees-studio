import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import App from './App'
import './estilos.css'

registerSW({ immediate: true })
// Las fuentes se usan también dentro de los lienzos (nombre en la base), así que se piden desde el inicio.
void document.fonts?.load('20px "Mochiy Pop One"')
void document.fonts?.load('20px "Zen Maru Gothic"')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
