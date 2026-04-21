# Deploy — Controla KZ Backend

## Opção 1: Neon.tech + Render.com (GRÁTIS para testar)

### 1. Base de dados gratuita (Neon.tech)
1. Vai a https://neon.tech e cria conta gratuita
2. Cria um novo projecto → copia a connection string (DATABASE_URL)
3. No painel Neon, abre o SQL Editor e corre o conteúdo de `schema.sql`

### 2. Backend gratuito (Render.com)
1. Vai a https://render.com e cria conta gratuita
2. New → Web Service → conecta ao teu repositório GitHub
3. Configura:
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Runtime: Node
4. Em "Environment Variables", adiciona:
   - DATABASE_URL = (copia do Neon.tech)
   - JWT_SECRET = (gera uma string aleatória longa)
   - JWT_ADMIN_SECRET = (outra string aleatória longa)
   - CORS_ORIGIN = https://controlakz-app.surge.sh
   - NODE_ENV = production
5. Deploy → copia a URL (ex: https://controla-kz-api.onrender.com)

### 3. Frontend
No ficheiro `.env` do projecto controla-kz:
```
VITE_API_URL=https://controla-kz-api.onrender.com
```
Faz rebuild: `npm run build`
Faz deploy: surge dist controlakz-app.surge.sh

---

## Opção 2: VPS AngoeWeb / DigitalOcean (PRODUÇÃO)

### 1. PostgreSQL no servidor
```bash
sudo apt install postgresql
sudo -u postgres psql
CREATE DATABASE controlakz;
CREATE USER ckz WITH PASSWORD 'senha_forte';
GRANT ALL ON DATABASE controlakz TO ckz;
\q
psql -U ckz controlakz < schema.sql
```

### 2. Node.js + PM2
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo bash -
sudo apt install nodejs
sudo npm install -g pm2

# Copia os ficheiros do backend para o servidor
cd /var/www/controla-kz-api
npm install

# Cria o .env
cp .env.example .env
nano .env   # preenche com os valores reais

# Inicia com PM2
pm2 start src/app.js --name controla-kz-api
pm2 save
pm2 startup
```

### 3. Nginx como proxy reverso
```nginx
server {
    listen 80;
    server_name api.controlakz.ao;

    location / {
        proxy_pass http://localhost:4000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```
```bash
sudo certbot --nginx -d api.controlakz.ao  # SSL grátis
```

---

## Capacidade esperada

| Servidor | Users registados | Activos simultâneos |
|----------|-----------------|---------------------|
| Render Free | até 10.000 | ~50-100 |
| VPS 2GB RAM | até 100.000 | ~1.000-5.000 |
| VPS 8GB RAM | ilimitado | ~10.000-50.000 |
| Cluster (3+ VPS) | ilimitado | 100.000+ |
