import { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Send, User } from 'lucide-react';
import api, { auth } from '../lib/api.js';

export default function Conversas() {
  const u = auth.usuarioAtual();
  const { leadId } = useParams();
  const nav = useNavigate();
  const [lista, setLista] = useState([]);
  const [mensagens, setMensagens] = useState([]);
  const [leadAtual, setLeadAtual] = useState(null);
  const [rascunho, setRascunho] = useState('');
  const [enviando, setEnviando] = useState(false);
  const fim = useRef(null);

  useEffect(() => {
    if (!u?.clinica_id) return;
    api.get(`/dashboard/${u.clinica_id}/conversas`).then(r => setLista(r.data.conversas || []));
    const t = setInterval(() => {
      api.get(`/dashboard/${u.clinica_id}/conversas`).then(r => setLista(r.data.conversas || []));
    }, 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!leadId || !u?.clinica_id) return;
    api.get(`/dashboard/${u.clinica_id}/conversas/${leadId}`).then(r => {
      setLeadAtual(r.data.lead);
      setMensagens(r.data.mensagens);
      setTimeout(() => fim.current?.scrollIntoView(), 50);
    });
  }, [leadId]);

  async function enviar(e) {
    e.preventDefault();
    if (!rascunho.trim() || enviando) return;
    setEnviando(true);
    try {
      await api.post(`/dashboard/${u.clinica_id}/conversas/${leadId}/mensagem`, { texto: rascunho });
      setRascunho('');
      const r = await api.get(`/dashboard/${u.clinica_id}/conversas/${leadId}`);
      setMensagens(r.data.mensagens);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex h-full">
      {/* Lista */}
      <div className="w-80 border-r border-bg-border overflow-y-auto">
        <div className="p-4 border-b border-bg-border">
          <h2 className="font-semibold">Conversas</h2>
          <p className="text-xs text-neutral-500 mt-1">{lista.length} ativas</p>
        </div>
        {lista.map(c => (
          <button
            key={c.id}
            onClick={() => nav(`/conversas/${c.id}`)}
            className={`w-full text-left p-3 border-b border-bg-border hover:bg-bg-hover transition ${c.id === leadId ? 'bg-bg-hover' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-medium truncate">{c.nome || c.telefone || 'Sem nome'}</div>
              <div className="text-xs text-neutral-500">{c.score_intencao ?? '-'}</div>
            </div>
            <div className="text-xs text-neutral-500 mt-1 truncate">{c.procedimento_interesse || 'sem interesse definido'}</div>
            <div className="mt-1">
              <span className="tag">{c.estado}</span>
            </div>
          </button>
        ))}
        {lista.length === 0 && (
          <div className="p-6 text-center text-neutral-500 text-sm">Sem conversas ainda.</div>
        )}
      </div>

      {/* Histórico */}
      <div className="flex-1 flex flex-col">
        {leadAtual ? (
          <>
            <div className="p-4 border-b border-bg-border flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-bg-hover flex items-center justify-center">
                <User size={16} className="text-neutral-400" />
              </div>
              <div>
                <div className="font-medium">{leadAtual.nome || leadAtual.telefone}</div>
                <div className="text-xs text-neutral-500">{leadAtual.estado} · score {leadAtual.score_intencao ?? '-'}</div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {mensagens.map(m => (
                <div key={m.id} className={`flex ${m.direcao === 'enviada' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[70%] rounded-2xl px-4 py-2 ${m.direcao === 'enviada' ? 'bg-accent-500/15 text-neutral-100' : 'bg-bg-card border border-bg-border'}`}>
                    <div className="whitespace-pre-wrap text-sm">{m.conteudo}</div>
                    <div className="text-[10px] text-neutral-500 mt-1">
                      {new Date(m.criado_em).toLocaleString('pt-BR')} · {m.enviado_por}
                    </div>
                  </div>
                </div>
              ))}
              <div ref={fim} />
            </div>

            <form onSubmit={enviar} className="p-3 border-t border-bg-border flex gap-2">
              <input
                className="input flex-1"
                placeholder="Assumir conversa e enviar mensagem…"
                value={rascunho}
                onChange={e => setRascunho(e.target.value)}
              />
              <button className="btn-primary" disabled={enviando || !rascunho.trim()}>
                <Send size={16} />
              </button>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-neutral-500">
            Selecione uma conversa
          </div>
        )}
      </div>
    </div>
  );
}
