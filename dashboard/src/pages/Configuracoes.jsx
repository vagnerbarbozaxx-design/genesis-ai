import { useEffect, useState } from 'react';
import { Save, Plus, Trash2 } from 'lucide-react';
import api, { auth } from '../lib/api.js';

export default function Configuracoes() {
  const u = auth.usuarioAtual();
  const [cfg, setCfg] = useState(null);
  const [salvo, setSalvo] = useState(false);

  useEffect(() => {
    if (!u?.clinica_id) return;
    api.get(`/dashboard/${u.clinica_id}/config`).then(r => setCfg({
      ...r.data,
      procedimentos: r.data.procedimentos || [],
      profissionais: r.data.profissionais || [],
      diferenciais: r.data.diferenciais || [],
      formas_pagamento: r.data.formas_pagamento || [],
      prompt_overrides: r.data.prompt_overrides || {},
    }));
  }, []);

  async function salvar() {
    await api.put(`/dashboard/${u.clinica_id}/config`, cfg);
    setSalvo(true);
    setTimeout(() => setSalvo(false), 2000);
  }

  if (!cfg) return <div className="p-6 text-neutral-500">Carregando…</div>;

  function addProc() {
    setCfg({ ...cfg, procedimentos: [...cfg.procedimentos, { nome: '', preco_min: 0, preco_max: 0, duracao_min: 60 }] });
  }
  function delProc(i) {
    setCfg({ ...cfg, procedimentos: cfg.procedimentos.filter((_, idx) => idx !== i) });
  }
  function updProc(i, campo, valor) {
    const procs = [...cfg.procedimentos];
    procs[i] = { ...procs[i], [campo]: valor };
    setCfg({ ...cfg, procedimentos: procs });
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold mb-1">Configurações</h1>
          <p className="text-neutral-400">Customize o agente da sua clínica.</p>
        </div>
        <button onClick={salvar} className="btn-primary flex items-center gap-2">
          <Save size={16} /> Salvar
        </button>
      </div>

      {salvo && <div className="card mb-4 border-emerald-700/40 bg-emerald-500/5 text-emerald-300 text-sm">Salvo com sucesso 💛</div>}

      <div className="card mb-4">
        <h2 className="font-semibold mb-3">Identidade</h2>
        <label className="block text-sm text-neutral-300 mb-1">Nome da clínica</label>
        <input className="input w-full mb-3" value={cfg.nome || ''} onChange={e => setCfg({ ...cfg, nome: e.target.value })} />

        <label className="block text-sm text-neutral-300 mb-1">Nome da recepcionista virtual</label>
        <input className="input w-full" value={cfg.nome_recepcionista || ''} onChange={e => setCfg({ ...cfg, nome_recepcionista: e.target.value })} />
      </div>

      <div className="card mb-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold">Procedimentos</h2>
          <button onClick={addProc} className="btn-ghost text-sm flex items-center gap-1"><Plus size={14} />Adicionar</button>
        </div>
        <div className="space-y-2">
          {cfg.procedimentos.map((p, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 items-center">
              <input className="input col-span-5" placeholder="Nome" value={p.nome} onChange={e => updProc(i, 'nome', e.target.value)} />
              <input className="input col-span-2" type="number" placeholder="Min" value={p.preco_min} onChange={e => updProc(i, 'preco_min', +e.target.value)} />
              <input className="input col-span-2" type="number" placeholder="Max" value={p.preco_max} onChange={e => updProc(i, 'preco_max', +e.target.value)} />
              <input className="input col-span-2" type="number" placeholder="Min." value={p.duracao_min} onChange={e => updProc(i, 'duracao_min', +e.target.value)} />
              <button onClick={() => delProc(i)} className="col-span-1 text-rose-400 hover:text-rose-300"><Trash2 size={14} /></button>
            </div>
          ))}
          {cfg.procedimentos.length === 0 && <div className="text-sm text-neutral-500">Nenhum procedimento ainda.</div>}
        </div>
      </div>

      <div className="card mb-4">
        <h2 className="font-semibold mb-3">Prompt overrides</h2>
        <p className="text-sm text-neutral-500 mb-2">
          JSON livre que complementa o prompt mestre. Veja <code>docs/PROMPT-CUSTOMIZACAO.md</code>.
        </p>
        <textarea
          className="input w-full font-mono text-sm h-48"
          value={JSON.stringify(cfg.prompt_overrides, null, 2)}
          onChange={e => {
            try { setCfg({ ...cfg, prompt_overrides: JSON.parse(e.target.value) }); }
            catch {}
          }}
        />
      </div>
    </div>
  );
}
