import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { auth } from '../lib/api.js';

const COLUNAS = [
  { key: 'novo',         titulo: 'Novos' },
  { key: 'qualificado',  titulo: 'Qualificados' },
  { key: 'agendado',     titulo: 'Agendados' },
  { key: 'cliente',      titulo: 'Clientes' },
];

export default function Leads() {
  const u = auth.usuarioAtual();
  const nav = useNavigate();
  const [leads, setLeads] = useState([]);

  useEffect(() => {
    if (!u?.clinica_id) return;
    api.get(`/dashboard/${u.clinica_id}/leads`).then(r => setLeads(r.data.leads || []));
  }, []);

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <h1 className="text-2xl font-semibold mb-1">Leads</h1>
      <p className="text-neutral-400 mb-6">Funil de conversão. Clica num card pra abrir a conversa.</p>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {COLUNAS.map(col => {
          const itens = leads.filter(l => l.estado === col.key);
          return (
            <div key={col.key} className="bg-bg-card rounded-xl border border-bg-border p-3">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-sm">{col.titulo}</h2>
                <span className="text-xs text-neutral-500">{itens.length}</span>
              </div>
              <div className="space-y-2">
                {itens.map(l => (
                  <button
                    key={l.id}
                    onClick={() => nav(`/conversas/${l.id}`)}
                    className="w-full text-left p-3 rounded-lg bg-bg hover:bg-bg-hover border border-bg-border transition"
                  >
                    <div className="flex items-center justify-between">
                      <div className="font-medium truncate">{l.nome || l.telefone || 'Sem nome'}</div>
                      <span className="text-xs text-accent-400">{l.score_intencao ?? '-'}</span>
                    </div>
                    <div className="text-xs text-neutral-500 mt-1 truncate">
                      {l.procedimento_interesse || 'sem interesse'}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {(l.tags || []).slice(0, 3).map(t => <span key={t} className="tag">{t}</span>)}
                    </div>
                  </button>
                ))}
                {itens.length === 0 && (
                  <div className="text-xs text-neutral-600 py-6 text-center">—</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
