# Folio

Plataforma de inteligência documental e gestão de contratos em estrutura monorepo (`api/` e `web/`).

O projeto exercita um pipeline completo de ingestão, indexação, busca e alertas sobre contratos corporativos sem dependência de APIs externas pagas:

- **Ingestão assíncrona** com **ARQ + Redis** desacoplando upload HTTP da extração de texto e geração de embeddings.
- **Embeddings locais plugáveis** em CPU via `fastembed` (`intfloat/multilingual-e5-small`, 384 dimensões, PT-BR/EN) e provedor determinístico offline (`EMBEDDING_PROVIDER=deterministic`) para testes e CI.
- **Busca híbrida com Reciprocal Rank Fusion (`k = 60`)** combinando Full-Text Search em português (`tsvector` + `unaccent` + índice **GIN**) e busca vetorial por distância cosseno (`pgvector` + índice **HNSW**) no PostgreSQL 16.
- **Armazenamento de objetos S3 compatível (MinIO)** com deduplicação por `SHA-256` por departamento e download direto via **Presigned URLs** temporárias (sem trafegar binários pela API).
- **Extração determinística de prazos e valores** (datas PT-BR/EN/ISO, valores em `R$`/`USD`/`EUR` e avisos prévios relativos) integrada à ingestão, com fila de revisão humana (`pending_review` -> `confirmed` | `dismissed`) preservada em reprocessamentos.
- **Isolamento RBAC por departamento** (`admin`, `editor`, `viewer`) em todas as consultas, uploads, buscas, prazos, webhooks e logs.
- **Alertas automáticos por webhook** agendados via cron no ARQ, com proteção **anti-SSRF** (IPs literais + validação DNS no cadastro e no disparo), assinatura **HMAC-SHA256** (`X-Folio-Signature`), retries com backoff e cooldown de 24 horas.

---

## Stack e Decisões Técnicas

| Camada | Tecnologia | Decisão resumida |
| --- | --- | --- |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2.0 async (`asyncpg`), Alembic | Arquitetura em camadas (`core`, `models`, `schemas`, `services`, `api/v1`) com logs estruturados JSON e `X-Request-ID`. |
| Banco & Busca | PostgreSQL 16 (`pgvector`, `unaccent`, `tsvector`) | FTS em português com índice GIN + vetores `vector(384)` com índice HNSW no mesmo banco relacional, sem motor de busca externo. |
| Fila & Cron | Redis 7 + ARQ | Worker assíncrono leve para ingestão (`process_document`) e verificação horária de vencimentos (`check_deadline_alerts`). |
| Object Storage | MinIO (`pgsty/minio:latest` / S3v4) | Upload validado por extensão, MIME e magic bytes; downloads via Presigned URLs assinadas com `S3_PUBLIC_ENDPOINT_URL`. |
| Embeddings | `fastembed` / `DeterministicEmbeddingProvider` | Interface única (`EmbeddingProvider`) que roda localmente em CPU em produção e em sub-milissegundos sem rede nos testes. |
| Segurança | JWT (`PyJWT`), Argon2id (`pwdlib`), Anti-SSRF, HMAC-SHA256 | Escopo estrito por `department_id` para `editor`/`viewer`; bloqueio de redes privadas, loopback, link-local e DNS rebinding nos webhooks. |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, `lucide-react` | SPA com tema dark em camadas (toggle light), layout centralizado com moldura lateral, Command Palette (`Ctrl+K` / `Shift+K`) e cliente HTTP tipado. |

---

## Estrutura do Monorepo

```text
.
├── api/                     # Backend FastAPI, Alembic, worker ARQ e testes pytest
│   ├── alembic/             # Migrations (pgvector, document_chunks, deadlines/webhooks/alerts)
│   ├── app/
│   │   ├── api/             # Healthchecks e roteadores /api/v1
│   │   ├── core/            # Config, banco async, JWT/Argon2, logging JSON e request_id
│   │   ├── models/          # SQLAlchemy 2.0 models
│   │   ├── schemas/         # Contratos Pydantic v2
│   │   ├── services/        # Storage, extração, chunking, embeddings, busca RRF, prazos, SSRF e alertas
│   │   ├── seed.py          # Seed idempotente (3 departamentos + usuário admin)
│   │   └── worker.py        # Worker ARQ + cron de alertas
│   ├── tests/               # Testes de integração contra PostgreSQL 16 + Redis + MinIO reais
│   └── Dockerfile
├── web/                     # Frontend SPA React + TypeScript + Tailwind CSS
│   ├── src/                 # Contextos, cliente API tipado, Command Palette e 6 telas
│   ├── nginx.conf           # Fallback SPA para index.html
│   └── Dockerfile
├── .github/workflows/ci.yml # CI paralelo (API + Web)
└── docker-compose.yml       # Infra base (padrão) + stack completa (--profile full)
```

---

## Endpoints da API

### Observabilidade

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/health/live` | Liveness probe do processo HTTP |
| `GET` | `/health/ready` | Readiness probe validando conexão real com PostgreSQL, Redis e MinIO |

### `/api/v1`

| Grupo | Método | Rota | Permissão | Descrição |
| --- | --- | --- | --- | --- |
| Auth | `POST` | `/api/v1/auth/register` | Público (`viewer`) / `admin` (qualquer papel) | Cadastro de usuário |
| Auth | `POST` | `/api/v1/auth/login` | Público | Autenticação retornando JWT Bearer |
| Auth | `GET` | `/api/v1/auth/me` | Autenticado | Dados do usuário autenticado |
| Departamentos | `GET` | `/api/v1/departments` | Autenticado | Lista departamentos |
| Departamentos | `POST` | `/api/v1/departments` | `admin` | Cria departamento |
| Documentos | `POST` | `/api/v1/documents` | `admin`, `editor` | Upload (`PDF`, `DOCX`, `MD`), SHA-256 (`409` em duplicata), MinIO e fila ARQ |
| Documentos | `GET` | `/api/v1/documents` | Autenticado (escopo depto.) | Listagem paginada com filtros (`status`, `department_id`, `tag`, `q`) |
| Documentos | `GET` | `/api/v1/documents/{id}` | Autenticado (escopo depto.) | Metadados e status de processamento |
| Documentos | `GET` | `/api/v1/documents/{id}/download` | Autenticado (escopo depto.) | Gera Presigned URL temporária no MinIO |
| Documentos | `GET` | `/api/v1/documents/{id}/chunks` | Autenticado (escopo depto.) | Trechos indexados paginados com número de página |
| Documentos | `POST` | `/api/v1/documents/{id}/reprocess` | `admin`, `editor` (depto.) | Reseta para `pending` e reenfileira no ARQ (`202`) |
| Documentos | `DELETE` | `/api/v1/documents/{id}` | `admin`, `editor` (depto.) | Remove objeto do MinIO e registros no banco |
| Busca | `POST` / `GET` | `/api/v1/search` | Autenticado (escopo depto.) | Busca `hybrid` (RRF), `fulltext` ou `semantic` |
| Prazos | `GET` | `/api/v1/deadlines` | Autenticado (escopo depto.) | Listagem paginada com `urgency` e `days_remaining` dinâmicos |
| Prazos | `GET` | `/api/v1/deadlines/summary` | Autenticado (escopo depto.) | Contadores (`overdue`, `due_soon`, `on_track`, `completed`, `pending_review`, `total`) |
| Prazos | `POST` | `/api/v1/documents/{document_id}/deadlines` | `admin`, `editor` (depto.) | Cria prazo manual confirmado |
| Prazos | `PATCH` | `/api/v1/deadlines/{id}` | `admin`, `editor` (depto.) | Edita, confirma/descarta sugestão ou marca `completed_at` |
| Prazos | `DELETE` | `/api/v1/deadlines/{id}` | `admin`, `editor` (depto.) | Remove prazo |
| Prazos | `POST` | `/api/v1/deadlines/check-alerts` | `admin` | Dispara checagem e envio de alertas imediatamente |
| Webhooks | `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/webhooks` | `admin`, `editor` (depto.) | CRUD de endpoints com validação anti-SSRF e segredo HMAC |
| Alertas | `GET` | `/api/v1/alerts` | Autenticado (escopo depto.) | Histórico paginado de envios (`alert_logs`) |

---

## Como Executar

### 1. Modo Desenvolvimento (infra no Docker + API, Worker e Web locais)

**Requisitos:** Docker + Docker Compose, Python 3.12+ com `uv`, Node.js 20+.

```bash
# 1. Subir PostgreSQL 16 (pgvector), Redis 7 e MinIO (+ bucket folio-documents)
cp .env.example .env
docker compose up -d

# 2. Preparar backend, aplicar migrations e rodar seed idempotente
cd api
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run python -m app.seed

# 3. Iniciar API HTTP (Terminal 1)
uv run uvicorn app.main:app --reload --port 8000

# 4. Iniciar Worker ARQ (Terminal 2)
uv run arq app.worker.WorkerSettings

# 5. Iniciar Frontend Vite (Terminal 3, a partir da raiz)
cd ../web
cp .env.example .env
npm ci
npm run dev
```

- Frontend (dev): `http://localhost:5173`
- API / OpenAPI: `http://localhost:8000/docs`
- Console MinIO: `http://localhost:9001` (`folio` / `folio-secret`)
- Credenciais iniciais do seed: `admin@folio.local` / `ChangeMe123!`

> Todas as portas da infraestrutura podem ser sobrescritas no `.env` raiz (`DB_PORT`, `REDIS_PORT`, `MINIO_API_PORT`, `MINIO_CONSOLE_PORT`, `API_PORT`, `WEB_PORT`).

### 2. Stack Completa via Docker Compose (`--profile full`)

Sobe PostgreSQL, Redis, MinIO, API (aplicando `alembic upgrade head` e seed automaticamente), Worker ARQ e Frontend Nginx em um único comando:

```bash
cp .env.example .env
docker compose --profile full up --build -d
```

- Frontend (Nginx): `http://localhost:3000`
- API: `http://localhost:8000`

Para encerrar:

```bash
docker compose --profile full down
```

---

## Testes e Lint

### Backend (`api/`)

Requer PostgreSQL 16, Redis e MinIO em execução (`docker compose up -d`). Os testes criam automaticamente o banco `folio_test` e o bucket `folio-documents-test` e usam `EMBEDDING_PROVIDER=deterministic`.

```bash
cd api
uv run ruff check .
uv run ruff format --check .
uv run pytest
```

### Frontend (`web/`)

```bash
cd web
npx tsc --noEmit
npm run build
```
