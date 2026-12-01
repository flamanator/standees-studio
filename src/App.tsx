import { useState } from 'react'
import { useHoja } from './lib/db'
import type { Candidata } from './lib/types'
import Ajustes from './views/Ajustes'
import Biblioteca from './views/Biblioteca'
import Buscar from './views/Buscar'
import Estudio from './views/Estudio'
import Hoja from './views/Hoja'
import Lote from './views/Lote'
import Ventas from './views/Ventas'

export type Vista = 'buscar' | 'lote' | 'estudio' | 'hoja' | 'biblioteca' | 'ventas' | 'ajustes'

/** Lo que el Estudio tiene abierto: una foto por recortar o un diseño guardado. */
export type Trabajo = { tipo: 'foto'; candidata: Candidata; artista: string } | { tipo: 'recorte'; recorteId: string } | { tipo: 'diseno'; disenoId: string } | null

type Seccion = Exclude<Vista, 'lote'>
const ICONOS: Record<Seccion, React.ReactNode> = {
  buscar: (
    <>
      <circle cx="13" cy="13" r="8" fill="#ffd0e2" />
      <path d="M19 19l8 8" />
      <circle cx="13" cy="13" r="8" fill="none" />
    </>
  ),
  estudio: (
    <>
      <path d="M15 3c4 0 6 3 6 6 0 2-1 4-3 5 4 1 6 4 6 8v3H6v-3c0-4 2-7 6-8-2-1-3-3-3-5 0-3 2-6 6-6z" fill="#ffd0e2" />
      <path d="M5 27h20" />
    </>
  ),
  hoja: (
    <>
      <path d="M7 3h12l5 5v19H7z" fill="#fff" />
      <path d="M19 3v5h5" />
      <path d="M11 14h8M11 19h8" stroke="#ff8fb8" />
    </>
  ),
  biblioteca: (
    <>
      <rect x="4" y="6" width="9" height="12" rx="2" fill="#e2d8ff" />
      <rect x="17" y="6" width="9" height="12" rx="2" fill="#a8e6cf" />
      <path d="M3 24h24" />
    </>
  ),
  ventas: (
    <>
      <path d="M5 10h20l-2 16H7z" fill="#ffe38a" />
      <path d="M10 10a5 5 0 0110 0" />
    </>
  ),
  ajustes: (
    <>
      <circle cx="15" cy="15" r="9" fill="#e3f6ee" />
      <circle cx="15" cy="15" r="3" />
      <path d="M15 3v4M15 23v4M3 15h4M23 15h4" />
    </>
  ),
}
const NOMBRES: Record<Seccion, string> = { buscar: 'Buscar', estudio: 'Estudio', hoja: 'Hoja', biblioteca: 'Guardados', ventas: 'Ventas', ajustes: 'Ajustes' }

export default function App() {
  const [vista, setVista] = useState<Vista>('buscar')
  const [trabajo, setTrabajo] = useState<Trabajo>(null)
  const [hoja] = useHoja()
  const enHoja = hoja.reduce((n, r) => n + r.cantidad, 0)

  const abrir = (t: Trabajo) => {
    setTrabajo(t)
    setVista('estudio')
  }

  return (
    <div className="app">
      <nav className="nav" aria-label="Secciones">
        <div className="nav-marca">
          Standees
          <br />
          Studio
        </div>
        {(Object.keys(NOMBRES) as Seccion[]).map((v) => (
          <button key={v} className="pestana" aria-current={vista === v || (v === 'buscar' && vista === 'lote') ? 'page' : undefined} onClick={() => setVista(v)}>
            <svg viewBox="0 0 30 30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {ICONOS[v]}
            </svg>
            {NOMBRES[v]}
            {v === 'hoja' && enHoja > 0 && <span className="globo">{enHoja}</span>}
          </button>
        ))}
      </nav>
      <main className="contenido">
        {vista === 'buscar' && <Buscar abrir={abrir} ir={setVista} />}
        {vista === 'lote' && <Lote ir={setVista} />}
        {vista === 'estudio' && <Estudio trabajo={trabajo} abrir={abrir} ir={setVista} />}
        {vista === 'hoja' && <Hoja ir={setVista} />}
        {vista === 'biblioteca' && <Biblioteca abrir={abrir} ir={setVista} />}
        {vista === 'ventas' && <Ventas />}
        {vista === 'ajustes' && <Ajustes />}
      </main>
    </div>
  )
}
