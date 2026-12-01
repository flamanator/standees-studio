// Copia a public/vendor los archivos de IA que la app sirve desde su propio origen
// (así funcionan sin conexión una vez instalada la PWA).
import { cpSync, mkdirSync } from 'node:fs'
const pares = [
  ['node_modules/@mediapipe/tasks-vision/wasm', 'public/vendor/mediapipe'],
  ['node_modules/@upscalerjs/esrgan-slim/models/x2', 'public/vendor/esrgan-slim-x2'],
]
for (const [de, a] of pares) {
  mkdirSync(a, { recursive: true })
  cpSync(de, a, { recursive: true })
}
console.log('vendor listo')
