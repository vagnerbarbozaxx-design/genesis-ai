// Cliente axios autenticado pra API Genesis
import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 15000,
});

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem('genesis_token');
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('genesis_token');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export default api;

export const auth = {
  login: (email, senha) => axios.post('/api/auth/login', { email, senha }),
  logout: () => localStorage.removeItem('genesis_token'),
  usuarioAtual: () => {
    try {
      const t = localStorage.getItem('genesis_token');
      if (!t) return null;
      return JSON.parse(atob(t.split('.')[1]));
    } catch { return null; }
  },
};
