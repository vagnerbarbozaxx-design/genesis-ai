import { useEffect, useState } from 'react';
import { Users, MessageSquare, Calendar, TrendingUp } from 'lucide-react';
import api, { auth } from '../lib/api.js';

const cards = [
  { key: 'leads_novos',  label: 'Leads novos (30d)',     icon: Users,         cor: 'text-accent-400' },
  { key: 'agendamentos', label: 'Agendamentos (30d)',    icon: Calendar,      cor: 'text-emerald-400' },
  { key: 'conversao_media', label: 'Conversão média',    icon: TrendingUp,    cor: 'text-sky-400', sufixo: '%' },
  { key: 'no_shows',     label: 'No-shows (30d)',        icon: MessageSquare, cor: 'text-rose-400' },
];

export default function Dashboard() {
  const u = auth.usuarioAtual();
  const [dados, setDados] = useState(null);

  useEffect(() => {
    if (!u?.clinica_id) return;
    api.get(`/dashboard/${u.clinica_id}/metricas`).then(r => setDados(r.data)).catch(() => setDados({}));
  }, []);

  const v = dados?.ultimos_30_dias || {};
  const funil = dados?.funil || {};

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <h1 className="text-2xl font-semibold mb-1">Olá 💛</h1>
      <p className="text-neutral-400 mb-6">Aqui está como está sua clínica nos últimos 30 dias.</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {cards.map(({ key, label, icon: Icon, cor, sufixo }) => (
          <div key={key} className="card">
            <Icon className={cor} size={20} />
            <div className="mt-3 text-2xl font-semibold">
              {dados ? (v[key] ?? 0) : '—'}{sufixo || ''}
            </div>
            <div className="text-sm text-neutral-400 mt-1">{label}</div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2 className="font-semibold mb-4">Funil de conversão (30d)</h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {['novos', 'qualificados', 'agendados', 'clientes', 'perdidos'].map(etapa => (
            <div key={etapa} className="bg-bg p-4 rounded-lg border border-bg-border">
              <div className="text-xs uppercase tracking-wide text-neutral-500">{etapa}</div>
              <div className="text-xl font-semibold mt-1">{funil[etapa] ?? 0}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
