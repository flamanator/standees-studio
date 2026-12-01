import { useEffect, useRef, useState } from 'react'
import type { Vista } from '../App'
import { useAjustes, useHoja, useTabla } from '../lib/db'
import { pesos } from '../lib/costos'
import { descargar } from '../lib/imagenes'
import { distribuir, generarPdf, pintarHoja, prepararPiezas } from '../lib/pdf'
import { PRODUCTOS } from '../lib/types'

export default function Hoja({ ir }: { ir: (v: Vista) => void }) {
  const [hoja, setHoja, lista] = useHoja()
  const [ajustes] = useAjustes()
  const disenos = useTabla('disenos')
  const vista = useRef<HTMLDivElement>(null)
  const [resumen, setResumen] = useState({ hojas: 0, fuera: 0 })
  const [estado, setEstado] = useState('')
  const [error, setError] = useState('')

  const renglones = hoja.map((r) => ({ ...r, d: disenos.find((x) => x.id === r.disenoId) })).filter((r) => r.d)
  const firma = JSON.stringify([hoja, ajustes.margenMm, ajustes.separacionMm, ajustes.foamMm, disenos.map((d) => [d.id, d.creado, d.altoCm, d.producto, d.bordeMm, d.base, d.adornos.length, d.colorBorde, d.colorBorde2, d.suavizado])])

  useEffect(() => {
    if (!lista) return
    let vivo = true
    void (async () => {
      const dpi = 45
      const piezas = await prepararPiezas(hoja, ajustes, dpi)
      const { hojas, fuera } = distribuir(piezas, ajustes)
      if (!vivo || !vista.current) return
      const mapa = new Map(piezas.map((p) => [p.id, p]))
      vista.current.replaceChildren(...hojas.map((h, i) => pintarHoja(h, mapa, ajustes, dpi, i + 1, hojas.length)))
      setResumen({ hojas: hojas.length, fuera: fuera.length })
    })()
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firma, lista])

  function cantidad(id: string, n: number) {
    setHoja(hoja.map((r) => (r.disenoId === id ? { ...r, cantidad: n } : r)).filter((r) => r.cantidad > 0))
  }

  async function exportar() {
    setError('')
    try {
      const pdf = await generarPdf(hoja, ajustes, setEstado)
      descargar(pdf, `standees-${new Date().toISOString().slice(0, 10)}.pdf`)
    } catch (e) {
      setError(`No se pudo generar el PDF: ${e instanceof Error ? e.message : 'error desconocido'}`)
    }
    setEstado('')
  }

  const costoHoja = ajustes.costoPapel + ajustes.costoTinta

  if (lista && renglones.length === 0) {
    return (
      <>
        <header className="cabecera">
          <h1>Hoja de impresión</h1>
        </header>
        <div className="calco vacio">
          <p>La hoja está vacía. Abre un diseño en el Estudio y usa «Agregar a la hoja».</p>
          <button className="boton principal" onClick={() => ir('biblioteca')}>
            Ver guardados
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <header className="cabecera">
        <div>
          <h1>Hoja de impresión</h1>
          <p>Las piezas se acomodan solas en tamaño carta, con {ajustes.margenMm} mm de margen para la impresora.</p>
        </div>
        <button className="boton principal" disabled={!!estado} onClick={() => void exportar()}>
          {estado || 'Descargar PDF para imprimir'}
        </button>
      </header>
      <div className="dos">
        <div className="columna">
          {error && <p className="aviso error">{error}</p>}
          {resumen.fuera > 0 && <p className="aviso error">{resumen.fuera} pieza(s) no caben en una hoja carta ni giradas. Baja su tamaño en el Estudio.</p>}
          <div className="hojas" ref={vista} />
        </div>
        <div className="columna">
          <section className="calco">
            <h2>En esta tanda</h2>
            <table>
              <tbody>
                {renglones.map((r) => (
                  <tr key={r.disenoId}>
                    <td>
                      <strong>{r.d!.artista}</strong>
                      <br />
                      <span className="suave">
                        {PRODUCTOS[r.d!.producto].nombre} · {r.d!.altoCm} cm
                      </span>
                    </td>
                    <td className="num" style={{ whiteSpace: 'nowrap' }}>
                      <button className="boton chico" aria-label={`Una menos de ${r.d!.artista}`} onClick={() => cantidad(r.disenoId, r.cantidad - 1)}>
                        −
                      </button>
                      <strong style={{ display: 'inline-block', minWidth: 32, textAlign: 'center' }}>{r.cantidad}</strong>
                      <button className="boton chico" aria-label={`Una más de ${r.d!.artista}`} onClick={() => cantidad(r.disenoId, r.cantidad + 1)}>
                        +
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ marginTop: 12 }}>
              <strong>{resumen.hojas}</strong> hoja(s) · papel y tinta: <strong>{pesos(resumen.hojas * costoHoja)}</strong>
            </p>
            <button className="boton plano chico" onClick={() => setHoja([])}>
              Vaciar la hoja
            </button>
          </section>
          <section className="calco columna">
            <h2>Al imprimir en la Canon G3110</h2>
            <ol style={{ margin: 0, paddingLeft: 20 }} className="suave">
              <li>Tamaño carta, escala al 100 % o «tamaño real». No uses «ajustar a la página».</li>
              <li>Con márgenes: no actives «sin bordes», porque recorta las líneas de corte.</li>
              <li>Tipo de papel fotográfico y calidad alta.</li>
              <li>Prueba primero una hoja en papel bond y mide un standee con regla.</li>
              <li>Pega la hoja al foamicell, corta por la línea gris y abre la ranura de la base del grosor de tu foamicell ({ajustes.foamMm} mm).</li>
            </ol>
          </section>
        </div>
      </div>
    </>
  )
}
