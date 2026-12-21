import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import toast from 'react-hot-toast'
import { api, errorToast, fmtFecha } from '../api/client'

export interface PartidoReprogramable {
  id: number
  local: string
  visitante: string
  fecha: string
  hora: string | null
  cancha: string
  jornada: string
  fase: string
}

/** Cambia el día, la hora, la cancha o la jornada de un partido que aún no se juega (solo administrador). */
export default function ReprogramarPartido({ p, onClose }: { p: PartidoReprogramable; onClose: () => void }) {
  const qc = useQueryClient()
  const [fecha, setFecha] = useState(p.fecha)
  const [hora, setHora] = useState(p.hora ?? '')
  const [cancha, setCancha] = useState(p.cancha)
  const [jornada, setJornada] = useState(p.jornada)
  const guardar = useMutation({
    mutationFn: async () => (await api.put(`/partidos/${p.id}`, { fecha, hora: hora || null, cancha, jornada, fase: p.fase })).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['partidos'] })
      qc.invalidateQueries({ queryKey: ['derrotero'] })
      qc.invalidateQueries({ queryKey: ['cruces'] })
      qc.invalidateQueries({ queryKey: ['partido', p.id] })
      toast.success(`Partido reprogramado para el ${fmtFecha(fecha)}${hora ? ` a las ${hora}` : ''}`)
      onClose()
    },
    onError: errorToast,
  })
  return (
    <div className="fixed inset-0 z-30 flex overflow-y-auto bg-black/50 p-3 sm:p-4" onClick={onClose}>
      <div className="card m-auto w-full max-w-md" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Reprogramar partido">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold">Reprogramar partido</h2>
          <button onClick={onClose} aria-label="Cerrar" className="flex h-10 w-10 items-center justify-center rounded hover:bg-slate-100"><X size={18} /></button>
        </div>
        <p className="mb-3 text-sm text-slate-600">
          <b>{p.local}</b> vs <b>{p.visitante}</b> · antes: {fmtFecha(p.fecha)}{p.hora ? ` ${p.hora}` : ''}{p.cancha ? ` · ${p.cancha}` : ''}
        </p>
        <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); if (fecha) guardar.mutate() }}>
          <label className="block"><span className="lbl">Nuevo día</span><input type="date" className="input" value={fecha} onChange={(e) => setFecha(e.target.value)} autoFocus /></label>
          <label className="block"><span className="lbl">Hora (opcional)</span><input type="time" className="input" value={hora} onChange={(e) => setHora(e.target.value)} /></label>
          <label className="block"><span className="lbl">Cancha (opcional)</span><input className="input" value={cancha} onChange={(e) => setCancha(e.target.value)} /></label>
          <label className="block"><span className="lbl">Jornada</span><input className="input" value={jornada} onChange={(e) => setJornada(e.target.value)} /></label>
          <div className="col-span-2 mt-1 flex justify-end gap-2">
            <button type="button" className="btn btn-sec" onClick={onClose}>Cancelar</button>
            <button type="submit" className="btn btn-pri" disabled={!fecha || guardar.isPending}>Guardar cambios</button>
          </div>
        </form>
      </div>
    </div>
  )
}
