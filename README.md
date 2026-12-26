# Folio

Plataforma de inteligência documental e gestão de contratos em estrutura monorepo.

## Estrutura

- `api/` — Backend em Python 3.12+ com FastAPI, SQLAlchemy 2.0 async (`asyncpg`), Alembic, PostgreSQL 16 (`pgvector`), Redis e armazenamento S3 compatível (MinIO).
- `web/` — Reservado para o frontend em React + TypeScript (Fase 4).
- `docker-compose.yml` — Infraestrutura local (`postgres`, `redis`, `minio` + criação automática do bucket `folio-documents`).

## Como executar (Fase 1)

1. **Subir infraestrutura local:**
   ```bash
   cp .env.example .env
   docker compose up -d
   ```

2. **Configurar e preparar a API:**
   ```bash
   cd api
   cp .env.example .env
   uv sync
   uv run alembic upgrade head
   uv run python -m app.seed
   ```

3. **Iniciar a API e o Worker ARQ:**
   ```bash
   # Terminal 1 — Servidor HTTP
   uv run uvicorn app.main:app --reload

   # Terminal 2 — Worker de ingestão e embeddings (ARQ + Redis)
   uv run arq app.worker.WorkerSettings
   ```

4. **Qualidade e testes:**
   ```bash
   uv run ruff check .
   uv run ruff format --check .
   uv run pytest
   ```
