# EasyToPrint — Smart QR Printing & Print Shop Automation SaaS

Production monorepo for **EasyToPrint** (`https://easytoprint.app`).

## Repository Structure

```text
EasyToPrint/
├── frontend/          # React 19 + Vite 8 SPA + Cloudflare Pages Function (Cloudflare Pages)
├── backend/           # Node.js 22 + Express API + Supabase PostgreSQL + Cloudflare R2 (AWS Lightsail)
├── desktop-agent/     # Windows Electron Print Agent (Win32 Spooler + DPAPI Vault)
├── deployment/        # Cloudflare Workers/R2 CORS, AWS Lightsail & PM2 scripts, Nginx config
└── docs/              # Architecture, Deployment, Env Vars, and Migration Guides
```

## Independent Quickstart

### 1. Frontend (`http://localhost:5173`)
```bash
cd frontend
npm ci
npm run dev
```

### 2. Backend (`http://localhost:5000`)
```bash
cd backend
cp .env.example .env
npm ci
npm run dev
```

### 3. Windows Desktop Print Agent
```bash
cd desktop-agent
npm ci
npm run build
```

## Production Build Verification

```bash
# Frontend (Cloudflare Pages)
cd frontend && npm ci && npm run typecheck && npm run build

# Backend (AWS Lightsail)
cd ../backend && npm ci && npm run typecheck && npm run build && npm test
```

## Documentation

- [Architecture Overview](./docs/ARCHITECTURE.md)
- [Frontend Deployment (Cloudflare Pages)](./docs/FRONTEND_DEPLOYMENT.md)
- [Backend & Desktop Agent Deployment (AWS Lightsail, Supabase, R2)](./docs/BACKEND_DEPLOYMENT.md)
- [Environment Variables Reference](./docs/ENVIRONMENT_VARIABLES.md)
- [Migration & Rollback Guide](./docs/MIGRATION_GUIDE.md)
