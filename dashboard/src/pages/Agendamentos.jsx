import { useEffect, useState } from 'react';
import { Calendar, Clock, User } from 'lucide-react';
import api, { auth } from '../lib/api.js';

const STATUS = {
  agendado:   { label: 'Agendado',   cor: 'bg-sky-500/15 text-sky-300' },
  confirmado: { label: 'Confirmado', cor: 'bg-emerald-500/15 text-emerald-300' },
  realizado:  { label: 'Realizado',  cor: 'bg-accent-500/15 text-accent-300' },
  'no-show':  { label: 'No-show',    cor: 'bg-rose-500/15 text-rose-300' },
  cancelado:  { label: 'Cancelado',  cor: 'bg-neutral-500/15 text-neutral-300' },
};

export default function Agendamentos() {
  const u = auth.usuarioAtual();
  const [lista, setLista] = useState([]);

  useEffect(() => {
    if (!u?.clinica_id) return;
    api.get(`/dashboard/${u.clinica_id}/agendamentos`).then(r => setLista(r.data.agendamentos || []));
  }, []);

  // Agrupa por dia
  const porDia = lista.reduce((acc, a) => {
    const dia = new Date(a.data_hora).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'short' });
    (acc[dia] = acc[dia] || []).push(a);
    return acc;
  }, {});

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <h1 className="text-2xl font-semibold mb-1">Agendamentos</h1>
      <p className="text-neutral-400 mb-6">Próximos compromissos e histórico recente.</p>

      {Object.entries(porDia).map(([dia, ags]) => (
        <div key={dia} className="mb-6">
          <h2 className="text-sm uppercase tracking-wide text-neutral-500 mb-2">{dia}</h2>
          <div className="space-y-2">
            {ags.map(a => {
              const hora = new Date(a.data_hora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
              const s = STATUS[a.status] || STATUS.agendado;
              return (
                <div key={a.id} className="card flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="flex flex-col items-center text-accent-400">
                      <Clock size={16} />
                      <span className="text-sm font-semibold mt-1">{hora}</span>
                    </div>
                    <div>
                      <div className="font-medium">{a.lead_nome || a.telefone}</div>
                      <div className="text-sm text-neutral-400">{a.procedimento} · {a.profissional || '—'}</div>
                    </div>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded ${s.cor}`}>{s.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {lista.length === 0 && (
        <div className="card text-center text-neutral-500 py-12">
          <Calendar className="mx-auto mb-2 text-neutral-600" size={28} />
          Nenhum agendamento na próxima semana.
        </div>
      )}
    </div>
  );
}
