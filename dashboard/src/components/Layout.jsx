import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { MessageSquare, Calendar, Users, Settings, LayoutDashboard, LogOut, Sparkles } from 'lucide-react';
import { auth } from '../lib/api.js';

const navItems = [
  { to: '/',              label: 'Dashboard',     icon: LayoutDashboard },
  { to: '/conversas',     label: 'Conversas',     icon: MessageSquare },
  { to: '/agendamentos',  label: 'Agendamentos',  icon: Calendar },
  { to: '/leads',         label: 'Leads',         icon: Users },
  { to: '/configuracoes', label: 'Configurações', icon: Settings },
];

export default function Layout() {
  const nav = useNavigate();
  const u = auth.usuarioAtual();

  function sair() {
    auth.logout();
    nav('/login');
  }

  return (
    <div className="flex h-full">
      {/* Sidebar */}
      <aside className="w-60 bg-bg-card border-r border-bg-border flex flex-col">
        <div className="px-5 py-5 flex items-center gap-2 border-b border-bg-border">
          <Sparkles className="text-accent-500" size={22} />
          <span className="font-semibold text-lg">Genesis AI</span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-lg transition ${
                  isActive
                    ? 'bg-accent-500/10 text-accent-400'
                    : 'text-neutral-400 hover:bg-bg-hover hover:text-neutral-100'
                }`
              }
            >
              <Icon size={18} />
              <span className="text-sm">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-3 border-t border-bg-border">
          <div className="px-3 py-2 text-xs text-neutral-500 truncate">{u?.papel || 'dona'}</div>
          <button onClick={sair} className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-neutral-400 hover:bg-bg-hover hover:text-neutral-100 transition">
            <LogOut size={18} />
            <span className="text-sm">Sair</span>
          </button>
        </div>
      </aside>

      {/* Conteúdo */}
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
    </div>
  );
}
