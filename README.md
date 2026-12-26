# Folio

Plataforma de inteligência documental e gestão de contratos construída com FastAPI, React, PostgreSQL 16 (`pgvector`), Redis 7 e MinIO.

O projeto foi criado para fins de estudo sobre processamento assíncrono com workers e cron, busca híbrida combinando texto exato e vetores (RRF), armazenamento de objetos com Presigned URLs, controle de acesso por departamento (RBAC) e envio seguro de webhooks. Você sobe arquivos PDF, DOCX ou Markdown, o sistema extrai e indexa o conteúdo página por página, permite buscar trechos apontando a página de origem, sugere prazos e valores contratuais para revisão humana e dispara alertas automáticos antes do vencimento.

## Stack

- **API e Worker:** Python 3.12, FastAPI, SQLAlchemy 2.0 async (`asyncpg`), Alembic, ARQ, `pypdf`, `python-docx`, `fastembed`
- **Banco e fila:** PostgreSQL 16 (`pgvector`, `unaccent`, `tsvector`) e Redis 7
- **Storage:** MinIO (compatível com S3v4)
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS e `lucide-react`
- **Infraestrutura:** Docker Compose e GitHub Actions

## Decisões técnicas

- **Ingestão assíncrona (ARQ + Redis):** o upload HTTP grava o arquivo no MinIO com `status = pending` e enfileira o job `process_document`, evitando travar a API durante extração de texto, chunking e geração de embeddings. Falhas ficam registradas no documento e podem ser reprocessadas via endpoint.
- **Embeddings locais plugáveis:** a interface `EmbeddingProvider` roda localmente em CPU via `fastembed` (`intfloat/multilingual-e5-small`, 384 dimensões, PT-BR/EN) sem depender de APIs externas pagas, e alterna para `DeterministicEmbeddingProvider` nos testes e CI (`EMBEDDING_PROVIDER=deterministic`).
- **Busca híbrida com RRF no PostgreSQL:** `document_chunks` mantém índice GIN em `search_vector` (`tsvector` com `unaccent` + stemming em português) e índice HNSW em `embedding` (`vector(384)`, distância cosseno). A busca combina os dois rankings usando Reciprocal Rank Fusion (`k = 60`), retornando o trecho e o número exato da página.
- **Storage S3 e Presigned URLs:** uploads validam extensão, MIME e *magic bytes*, bloqueiam duplicatas por SHA-256 no mesmo departamento (`409 Conflict`) e liberam downloads via Presigned URLs temporárias do MinIO, sem trafegar binários pela API.
- **Extração determinística de prazos:** durante a ingestão, um extrator offline em Python identifica datas (PT-BR, EN, ISO), avisos prévios relativos e valores monetários (`R$`, `USD`, `EUR`), criando sugestões em `pending_review` com página e trecho de origem. Reprocessamentos preservam prazos já confirmados, descartados ou manuais.
- **RBAC e segurança nos webhooks:** autenticação JWT + Argon2id com isolamento estrito por `department_id` para `editor` e `viewer`. O cron horário de alertas revalida URLs contra SSRF (IPs privados, loopback, link-local e DNS rebinding), assina o payload com `X-Folio-Signature` (HMAC-SHA256), aplica retries com backoff e respeita cooldown de 24 horas.

## Estrutura do monorepo

```text
.
├── api/                     # Backend FastAPI, Alembic, worker ARQ e testes pytest
│   ├── alembic/             # Migrations (pgvector, document_chunks, deadlines/webhooks/alerts)
│   ├── app/
│   │   ├── api/             # Healthchecks e roteadores /api/v1
│   │   ├── core/            # Config, banco async, JWT/Argon2, logging JSON e X-Request-ID
│   │   ├── models/          # SQLAlchemy 2.0 models
│   │   ├── schemas/         # Contratos Pydantic v2
│   │   ├── services/        # Storage, extração, chunking, embeddings, busca RRF, prazos, SSRF e alertas
│   │   ├── seed.py          # Seed idempotente (3 departamentos + usuário admin)
│   │   └── worker.py        # Worker ARQ + cron de alertas
│   ├── tests/               # Testes de integração contra PostgreSQL 16, Redis e MinIO reais
│   └── Dockerfile
├── web/                     # Frontend SPA React + TypeScript + Tailwind CSS (Command Palette, 6 telas)
│   ├── src/
│   ├── nginx.conf
│   └── Dockerfile
├── .github/workflows/ci.yml # CI paralelo (API + Web)
└── docker-compose.yml       # Infra base (padrão) + stack completa (--profile full)
```

## Endpoints

### Observabilidade

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/health/live` | Liveness probe do processo HTTP |
| `GET` | `/health/ready` | Readiness probe validando conexão real com PostgreSQL, Redis e MinIO |

### `/api/v1`

| Grupo | Método | Rota | Permissão | Descrição |
| :--- | :--- | :--- | :--- | :--- |
| Auth | `POST` | `/api/v1/auth/register` | Público (`viewer`) / `admin` | Cadastro de usuário |
| Auth | `POST` | `/api/v1/auth/login` | Público | Autenticação retornando JWT Bearer |
| Auth | `GET` | `/api/v1/auth/me` | Autenticado | Dados do usuário autenticado |
| Departamentos | `GET` | `/api/v1/departments` | Autenticado | Lista departamentos |
| Departamentos | `POST` | `/api/v1/departments` | `admin` | Cria departamento |
| Documentos | `POST` | `/api/v1/documents` | `admin`, `editor` | Upload (PDF, DOCX, MD), SHA-256 (`409` em duplicata), MinIO e fila ARQ |
| Documentos | `GET` | `/api/v1/documents` | Autenticado (depto.) | Listagem paginada com filtros (`status`, `department_id`, `tag`, `q`) |
| Documentos | `GET` | `/api/v1/documents/{id}` | Autenticado (depto.) | Metadados e status de processamento |
| Documentos | `GET` | `/api/v1/documents/{id}/download` | Autenticado (depto.) | Gera Presigned URL temporária no MinIO |
| Documentos | `GET` | `/api/v1/documents/{id}/chunks` | Autenticado (depto.) | Trechos indexados paginados com número de página |
| Documentos | `POST` | `/api/v1/documents/{id}/reprocess` | `admin`, `editor` (depto.) | Reseta para `pending` e reenfileira no ARQ (`202`) |
| Documentos | `DELETE` | `/api/v1/documents/{id}` | `admin`, `editor` (depto.) | Remove objeto do MinIO e registros no banco |
| Busca | `POST` / `GET` | `/api/v1/search` | Autenticado (depto.) | Busca `hybrid` (RRF), `fulltext` ou `semantic` |
| Prazos | `GET` | `/api/v1/deadlines` | Autenticado (depto.) | Listagem paginada com `urgency` e `days_remaining` dinâmicos |
| Prazos | `GET` | `/api/v1/deadlines/summary` | Autenticado (depto.) | Contadores (`overdue`, `due_soon`, `on_track`, `completed`, `pending_review`, `total`) |
| Prazos | `POST` | `/api/v1/documents/{document_id}/deadlines` | `admin`, `editor` (depto.) | Cria prazo manual confirmado |
| Prazos | `PATCH` | `/api/v1/deadlines/{id}` | `admin`, `editor` (depto.) | Edita, confirma/descarta sugestão ou marca `completed_at` |
| Prazos | `DELETE` | `/api/v1/deadlines/{id}` | `admin`, `editor` (depto.) | Remove prazo |
| Prazos | `POST` | `/api/v1/deadlines/check-alerts` | `admin` | Dispara checagem e envio de alertas imediatamente |
| Webhooks | `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/webhooks` | `admin`, `editor` (depto.) | CRUD de endpoints com validação anti-SSRF e segredo HMAC |
| Alertas | `GET` | `/api/v1/alerts` | Autenticado (depto.) | Histórico paginado de envios (`alert_logs`) |

## Como rodar localmente

### Modo desenvolvimento

Requisitos: Docker + Docker Compose, Python 3.12+ com `uv` e Node.js 20+.

Sobe PostgreSQL 16 (`pgvector`), Redis 7 e MinIO (com criação automática do bucket `folio-documents`):

```bash
cp .env.example .env
docker compose up -d
```

Na pasta `api/`, instale as dependências, aplique as migrations, rode o seed e inicie a API:

```bash
cd api
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run python -m app.seed
uv run uvicorn app.main:app --reload --port 8000
```

Em outro terminal dentro de `api/`, inicie o worker ARQ:

```bash
uv run arq app.worker.WorkerSettings
```

Na pasta `web/`, inicie o frontend:

```bash
cd web
cp .env.example .env
npm ci
npm run dev
```

- **Frontend (dev):** `http://localhost:5173`
- **API / OpenAPI:** `http://localhost:8000/docs`
- **Console MinIO:** `http://localhost:9001` (`folio` / `folio-secret`)
- **Usuário inicial do seed:** `admin@folio.local` / `ChangeMe123!`

As portas podem ser sobrescritas no `.env` da raiz (`DB_PORT`, `REDIS_PORT`, `MINIO_API_PORT`, `MINIO_CONSOLE_PORT`, `API_PORT`, `WEB_PORT`).

### Stack completa com Docker

Para subir PostgreSQL, Redis, MinIO, API (aplicando migrations e seed automaticamente), worker ARQ e frontend Nginx de uma vez:

```bash
cp .env.example .env
docker compose --profile full up --build -d
```

O frontend fica disponível em `http://localhost:3000` e a API em `http://localhost:8000`. Para encerrar:

```bash
docker compose --profile full down
```

## Testes e verificação

Na API (com `docker compose up -d` em execução; os testes criam automaticamente o banco `folio_test`, o bucket `folio-documents-test` e usam `EMBEDDING_PROVIDER=deterministic`):

```bash
cd api
uv run ruff check .
uv run ruff format --check .
uv run pytest
```

No frontend:

```bash
cd web
npx tsc --noEmit
npm run build
```
