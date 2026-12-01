import { useState } from 'react'
import { buscarWeb } from '../lib/buscar'
import { useAjustes } from '../lib/db'
import type { Ajustes as TAjustes } from '../lib/types'

export default function Ajustes() {
  const [a, set] = useAjustes()
  const [prueba, setPrueba] = useState<{ ok: boolean; texto: string } | null>(null)
  async function probarWeb() {
    setPrueba({ ok: true, texto: 'Probando…' })
    try {
      const r = await buscarWeb('Lisa Blackpink full body', a.claveGoogle, a.cxGoogle)
      setPrueba(r.fotos.length ? { ok: true, texto: `Funciona: Google devolvió ${r.fotos.length} fotos.` } : { ok: false, texto: 'Google respondió, pero sin fotos. Revisa que el buscador tenga activadas «Búsqueda de imágenes» y «Buscar en toda la web».' })
    } catch (e) {
      setPrueba({ ok: false, texto: `Google rechazó la búsqueda: ${e instanceof Error ? e.message : 'sin respuesta'}` })
    }
  }
  const num = (k: keyof TAjustes, etiqueta: string, paso = 1, min = 0) => (
    <label className="campo" style={{ flex: '1 1 150px' }}>
      {etiqueta}
      <input type="number" min={min} step={paso} value={a[k] as number} onChange={(e) => set({ ...a, [k]: Number(e.target.value) })} />
    </label>
  )
  const txt = (k: keyof TAjustes, etiqueta: string, secreto = false, ejemplo = '') => (
    <label className="campo" style={{ flex: '1 1 240px' }}>
      {etiqueta}
      <input type={secreto ? 'password' : 'text'} autoComplete="off" placeholder={ejemplo} value={a[k] as string} onChange={(e) => set({ ...a, [k]: e.target.value.trim() })} />
    </label>
  )
  return (
    <>
      <header className="cabecera">
        <div>
          <h1>Ajustes</h1>
          <p>Se guardan solo en este dispositivo.</p>
        </div>
      </header>
      <div className="columna" style={{ maxWidth: 760 }}>
        <section className="calco columna">
          <h2>Material e impresión</h2>
          <div className="fila">
            {num('foamMm', 'Grosor del foamicell (mm)', 0.5, 1)}
            {num('margenMm', 'Margen de la hoja (mm)', 0.5, 3)}
            {num('separacionMm', 'Separación entre piezas (mm)', 0.5, 1)}
          </div>
          <p className="suave">El grosor define la ranura de la base y el largo de la pestaña. El margen de 5 mm es seguro para la Canon G3110 imprimiendo con bordes.</p>
        </section>
        <section className="calco columna">
          <h2>Costos</h2>
          <div className="fila">
            {num('costoPapel', 'Papel por hoja ($)', 0.5)}
            {num('costoTinta', 'Tinta por hoja ($)', 0.5)}
            {num('costoFoam', 'Foamicell por hoja carta ($)', 0.5)}
            {num('costoHora', 'Tu hora de trabajo ($)', 5)}
            {num('multiplicador', 'Precio = costo ×', 0.1, 1)}
          </div>
        </section>
        <section className="calco columna">
          <h2>Tu marca</h2>
          <label className="campo">
            Nombre de tu tienda (aparece en el catálogo y al pie de las hojas)
            <input value={a.marca} onChange={(e) => set({ ...a, marca: e.target.value })} />
          </label>
        </section>
        <section className="calco columna">
          <h2>Búsqueda inteligente y bases con IA (opcional)</h2>
          <p className="suave">
            Con una API key de Anthropic, Claude interpreta lo que escribes («Jungkook con traje negro»), elige las mejores fotos y diseña la base según el artista. Cada búsqueda cuesta centavos de dólar
            y se cobra a tu cuenta. Sin la key, todo lo demás funciona igual.
          </p>
          {txt('claveAnthropic', 'API key de Anthropic', true, 'sk-ant-…')}
        </section>
        <section className="calco columna">
          <h2>Buscador de Google (solo cuentas antiguas)</h2>
          <p className="aviso">
            Google cerró esta API a cuentas nuevas y la apaga por completo el 1 de enero de 2027. Si tu proyecto de Google no la tenía desde antes, la prueba responderá «This project does not have the
            access». En ese caso usa los botones de Google Imágenes, Pinterest y Kpopping de la pantalla Buscar y pega ahí la foto.
          </p>
          <div className="fila">
            {txt('claveGoogle', 'API key de Google', true)}
            {txt('cxGoogle', 'Identificador del buscador (cx)')}
          </div>
          <div className="fila">
            <button className="boton menta" disabled={!a.claveGoogle || !a.cxGoogle} onClick={() => void probarWeb()}>
              Probar el buscador web
            </button>
            <span className="etiqueta" style={{ background: a.claveGoogle && a.cxGoogle ? undefined : '#ffd3d3' }}>
              {a.claveGoogle && a.cxGoogle ? 'Activado' : !a.claveGoogle && !a.cxGoogle ? 'Apagado: faltan los dos datos' : a.claveGoogle ? 'Apagado: falta el identificador (cx)' : 'Apagado: falta la API key'}
            </span>
          </div>
          {prueba && <p className={`aviso ${prueba.ok ? '' : 'error'}`}>{prueba.texto}</p>}
          <p className="suave">Las llaves se guardan sin cifrar en este navegador. Úsalas solo en tus propios dispositivos.</p>
        </section>
      </div>
    </>
  )
}
