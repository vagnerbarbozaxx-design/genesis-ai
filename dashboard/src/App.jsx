import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Conversas from './pages/Conversas.jsx';
import Agendamentos from './pages/Agendamentos.jsx';
import Leads from './pages/Leads.jsx';
import Configuracoes from './pages/Configuracoes.jsx';
import { auth } from './lib/api.js';

function RequireAuth({ children }) {
  return auth.usuarioAtual() ? children : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/conversas" element={<Conversas />} />
        <Route path="/conversas/:leadId" element={<Conversas />} />
        <Route path="/agendamentos" element={<Agendamentos />} />
        <Route path="/leads" element={<Leads />} />
        <Route path="/configuracoes" element={<Configuracoes />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
