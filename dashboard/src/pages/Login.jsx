import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { auth } from '../lib/api.js';

export default function Login() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);

  async function submeter(e) {
    e.preventDefault();
    setErro('');
    setCarregando(true);
    try {
      const r = await auth.login(email, senha);
      localStorage.setItem('genesis_token', r.data.token);
      nav('/');
    } catch (e) {
      setErro(e.response?.data?.erro === 'credenciais_invalidas'
        ? 'Email ou senha incorretos.'
        : 'Erro ao entrar. Tente novamente.');
    } finally {
      setCarregando(false);
    }
  }

  return (
    <div className="min-h-full flex items-center justify-center p-4">
      <form onSubmit={submeter} className="w-full max-w-sm card">
        <div className="flex items-center gap-2 mb-6">
          <Sparkles className="text-accent-500" size={26} />
          <h1 className="text-xl font-semibold">Genesis AI</h1>
        </div>
        <p className="text-sm text-neutral-400 mb-6">Bem-vinda de volta 💛</p>

        <label className="block text-sm text-neutral-300 mb-1">Email</label>
        <input className="input w-full mb-3" type="email" autoComplete="email"
          value={email} onChange={e => setEmail(e.target.value)} required />

        <label className="block text-sm text-neutral-300 mb-1">Senha</label>
        <input className="input w-full mb-4" type="password" autoComplete="current-password"
          value={senha} onChange={e => setSenha(e.target.value)} required />

        {erro && <div className="mb-3 text-sm text-red-400">{erro}</div>}

        <button className="btn-primary w-full" disabled={carregando}>
          {carregando ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </div>
  );
}
