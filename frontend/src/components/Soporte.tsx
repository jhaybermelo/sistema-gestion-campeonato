import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Eye, Paperclip, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { api, errorToast } from '../api/client'

export const ACEPTA = 'image/*,application/pdf'
const MAXIMO = 5 * 1024 * 1024

/** Las fotos del celular pesan mucho: se reducen a 1600 px en JPEG antes de subirlas. Los PDF van tal cual. */
async function preparar(archivo: File): Promise<Blob> {
  let blob: Blob = archivo
  if (archivo.type.startsWith('image/')) {
    const img = await createImageBitmap(archivo).catch(() => null)
    if (!img) throw new Error('No se pudo leer la imagen. Toma una captura o guárdala como JPG.')
    const escala = Math.min(1, 1600 / Math.max(img.width, img.height))
    const lienzo = document.createElement('canvas')
    lienzo.width = Math.round(img.width * escala)
    lienzo.height = Math.round(img.height * escala)
    const ctx = lienzo.getContext('2d')!
    ctx.fillStyle = '#fff' // las capturas PNG con transparencia quedarían negras en JPEG
    ctx.fillRect(0, 0, lienzo.width, lienzo.height)
    ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height)
    const jpg = await new Promise<Blob | null>((r) => lienzo.toBlob(r, 'image/jpeg', 0.82))
    if (!jpg) throw new Error('No se pudo preparar la imagen')
    blob = jpg
  }
  if (blob.size > MAXIMO) throw new Error('El archivo pesa más de 5 MB')
  return blob
}

export async function subirSoporte(url: string, archivo: File) {
  const blob = await preparar(archivo)
  await api.put(url, blob, { headers: { 'Content-Type': blob.type || 'application/octet-stream' }, timeout: 60000 })
}

/** Adjuntar, ver, cambiar o quitar el comprobante de un abono. `url` es la dirección del soporte en la API. */
export default function Soporte({ url, tiene, alCambiar, de = 'abono' }: { url: string; tiene: boolean; alCambiar: () => void; de?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [vista, setVista] = useState<{ href: string; tipo: string } | null>(null)
  useEffect(() => () => { if (vista) URL.revokeObjectURL(vista.href) }, [vista])

  const subir = useMutation({
    mutationFn: (f: File) => subirSoporte(url, f),
    onSuccess: () => { toast.success('Soporte guardado'); setVista(null); alCambiar() },
    onError: errorToast,
  })
  const ver = useMutation({
    mutationFn: async () => (await api.get<Blob>(url, { responseType: 'blob', timeout: 60000 })).data,
    onSuccess: (b) => setVista({ href: URL.createObjectURL(b), tipo: b.type }),
    onError: errorToast,
  })
  const quitar = useMutation({
    mutationFn: () => api.delete(url),
    onSuccess: () => { toast.success('Soporte eliminado'); setVista(null); alCambiar() },
    onError: errorToast,
  })

  return (
    <>
      <input ref={input} type="file" accept={ACEPTA} className="hidden" aria-label="Archivo del soporte"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) subir.mutate(f) }} />
      {tiene ? (
        <button type="button" className="btn btn-sec" disabled={ver.isPending} onClick={() => ver.mutate()}><Eye size={14} /> Ver soporte</button>
      ) : (
        <button type="button" className="btn btn-sec" disabled={subir.isPending} onClick={() => input.current?.click()}><Paperclip size={14} /> {subir.isPending ? 'Subiendo…' : 'Subir soporte'}</button>
      )}
      {vista && (
        <div role="dialog" aria-modal="true" aria-label={`Soporte del ${de}`} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4" onClick={() => setVista(null)}>
          <div className="flex max-h-full w-full max-w-lg flex-col gap-3 rounded-xl bg-white p-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold">Soporte del {de}</h3>
              <button type="button" className="btn btn-sec btn-icon" aria-label="Cerrar soporte" onClick={() => setVista(null)}><X size={16} /></button>
            </div>
            {vista.tipo === 'application/pdf'
              ? <p className="py-6 text-center text-sm text-slate-600">El soporte es un PDF. Descárgalo para verlo.</p>
              : <img src={vista.href} alt={`Comprobante del ${de}`} className="min-h-0 flex-1 object-contain" />}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="btn btn-sec" disabled={quitar.isPending} onClick={() => confirm('¿Eliminar este soporte?') && quitar.mutate()}>Eliminar</button>
              <button type="button" className="btn btn-sec" disabled={subir.isPending} onClick={() => input.current?.click()}>Cambiar</button>
              <a className="btn btn-pri" href={vista.href} download={`soporte.${vista.tipo === 'application/pdf' ? 'pdf' : 'jpg'}`}>Descargar</a>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
