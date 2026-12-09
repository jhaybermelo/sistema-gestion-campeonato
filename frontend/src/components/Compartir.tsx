import { Share2 } from 'lucide-react'
import toast from 'react-hot-toast'

/** Comparte la dirección actual (con sus filtros): en el celular abre el menú de compartir; si no, copia el enlace. */
export default function Compartir() {
  const compartir = async () => {
    const url = window.location.href
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ url }).catch(() => { /* el usuario cerró el menú */ })
      return
    }
    try {
      await navigator.clipboard.writeText(url)
      toast.success('Enlace copiado: pégalo en el grupo')
    } catch {
      window.prompt('Copia este enlace:', url)
    }
  }
  return <button type="button" className="btn btn-sec" onClick={compartir}><Share2 size={16} /> Compartir</button>
}
