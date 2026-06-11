# Deploy — Máquina de Prospecção (maquina.genesis-ia.tech)

VPS Hostinger `72.62.150.77`. **Não derruba nada existente** (Hermes/n8n, Genesis AI, demo).
A porta interna padrão é `8742` (incomum, provavelmente livre) — mas **confirme antes**.

---

## 0) Pré-requisitos que VOCÊ faz uma vez

**a) Autorizar a chave SSH** (pra eu conseguir deployar). No terminal do VPS:
```bash
mkdir -p ~/.ssh && echo "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIGq+4UbEnQ/AcJ7+PTKCyzsIAwbCBSUwDBpfkR8AUqqy vagnerbarbozaxx@Vagners-MacBook-Air.local" >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys
```

**b) DNS** do subdomínio: registro `A` → `maquina` → `72.62.150.77` (TTL 300).
Confirme a propagação: `dig +short maquina.genesis-ia.tech` deve retornar `72.62.150.77`.

---

## 1) Conferir portas em uso (ANTES de mexer)
```bash
ss -tlnp
```
Procure se `8742` aparece. Se aparecer, escolha outra porta livre (ex: 8743, 8755) e use no `.env` (`PORT=`) e no `proxy_pass` do nginx.

---

## 2) Subir o código pro servidor
Do meu Mac (ou via git). Exemplo com rsync, sem subir node_modules/.env/data:
```bash
rsync -az --delete \
  --exclude node_modules --exclude .env --exclude data/historico.json --exclude data/gastos.json \
  ~/genesis-ai/maquina-prospeccao/ root@72.62.150.77:/opt/maquina-prospeccao/
```

No servidor:
```bash
cd /opt/maquina-prospeccao
npm install --omit=dev
mkdir -p data
```

---

## 3) Configurar as chaves (.env) — NUNCA no código
```bash
cd /opt/maquina-prospeccao
cp .env.example .env
nano .env
```
Preencha:
```
GOOGLE_PLACES_API_KEY=...sua chave do Google Places (New)...
ANTHROPIC_API_KEY=...sua chave da Anthropic...
ANTHROPIC_MODEL=claude-sonnet-4-20250514
PORT=8742
ALLOWED_ORIGIN=https://maquina.genesis-ia.tech
RATE_LIMIT_MAX=30
RATE_LIMIT_WINDOW_MS=60000
DAILY_BUDGET_USD=5
COST_PER_ANALISE_USD=0.05
```
> Recomendo restringir a chave do Google no Google Cloud Console:
> **Application restrictions → IP addresses → `72.62.150.77`** e
> **API restrictions → Places API (New)**. Assim, mesmo vazando, ela não serve pra mais nada.

---

## 4) Rodar como serviço (systemd) — sobe sozinho, reinicia se cair
Crie `/etc/systemd/system/maquina-prospeccao.service`:
```ini
[Unit]
Description=Maquina de Prospeccao
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/maquina-prospeccao
EnvironmentFile=/opt/maquina-prospeccao/.env
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
User=root

[Install]
WantedBy=multi-user.target
```
Ativar:
```bash
systemctl daemon-reload
systemctl enable --now maquina-prospeccao
systemctl status maquina-prospeccao --no-pager
curl -s localhost:8742/api/saude   # deve dizer temGoogle:true, temClaude:true
```

---

## 5) Nginx — subdomínio próprio + HTTPS (não toca nos outros vhosts)
Crie `/etc/nginx/sites-available/maquina.genesis-ia.tech`:
```nginx
server {
    listen 80;
    server_name maquina.genesis-ia.tech;

    location / {
        proxy_pass http://127.0.0.1:8742;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Ativar + testar (o `nginx -t` garante que nada quebra antes de recarregar):
```bash
ln -s /etc/nginx/sites-available/maquina.genesis-ia.tech /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```
HTTPS (Let's Encrypt) — só pra esse domínio, sem mexer nos demais:
```bash
certbot --nginx -d maquina.genesis-ia.tech --redirect -n --agree-tos -m vagnerbarbozaxx@gmail.com
```

Pronto: **https://maquina.genesis-ia.tech**

---

## 6) Atualizações futuras
```bash
# do Mac:
rsync -az --exclude node_modules --exclude .env --exclude 'data/*.json' ~/genesis-ai/maquina-prospeccao/ root@72.62.150.77:/opt/maquina-prospeccao/
# no servidor:
cd /opt/maquina-prospeccao && npm install --omit=dev && systemctl restart maquina-prospeccao
```

## Logs e diagnóstico
```bash
journalctl -u maquina-prospeccao -f          # logs ao vivo
cat /opt/maquina-prospeccao/data/historico.json   # histórico salvo
cat /opt/maquina-prospeccao/data/gastos.json      # gasto por dia (USD)
```
