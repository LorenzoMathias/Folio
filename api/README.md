# Folio API

Backend da plataforma **Folio** construído com Python 3.12+, FastAPI, SQLAlchemy 2.0 (async), Alembic, PostgreSQL 16 + `pgvector`, Redis e MinIO/S3.

## Endpoints principais (Fases 1, 2 e 3)

- `GET /health/live` — Liveness probe
- `GET /health/ready` — Readiness probe (PostgreSQL, Redis e MinIO)
- `POST /api/v1/auth/register` — Cadastro de usuário
- `POST /api/v1/auth/login` — Autenticação JWT Bearer
- `GET /api/v1/auth/me` — Perfil do usuário autenticado
- `GET /api/v1/departments` e `POST /api/v1/departments` — Gestão de departamentos
- `POST /api/v1/documents` — Upload (`PDF`, `DOCX`, `MD`) com validação de tamanho/assinatura, deduplicação SHA-256 por departamento, envio ao MinIO e enfileiramento automático no ARQ
- `GET /api/v1/documents` — Listagem paginada com filtros e isolamento RBAC por departamento
- `GET /api/v1/documents/{id}` — Detalhes do documento
- `GET /api/v1/documents/{id}/download` — Geração de Presigned URL temporária
- `GET /api/v1/documents/{id}/chunks` — Listagem paginada dos trechos extraídos e indexados
- `POST /api/v1/documents/{id}/reprocess` — Reenfileira processamento assíncrono no ARQ (`202 Accepted`)
- `POST /api/v1/documents/{id}/deadlines` — Criação manual de prazo contratual (`admin`/`editor`)
- `DELETE /api/v1/documents/{id}` — Remoção no MinIO e no PostgreSQL
- `POST /api/v1/search` e `GET /api/v1/search` — Busca híbrida (`fulltext` + `semantic` com Reciprocal Rank Fusion `k=60`) com isolamento por departamento
- `GET /api/v1/deadlines`, `GET /api/v1/deadlines/summary`, `PATCH /api/v1/deadlines/{id}`, `DELETE /api/v1/deadlines/{id}` — Gestão de vencimentos, revisão humana (`pending_review|confirmed|dismissed`) e urgência dinâmica
- `POST /api/v1/deadlines/check-alerts` — Disparo manual da checagem de alertas (`admin`)
- `GET /api/v1/webhooks`, `POST /api/v1/webhooks`, `PATCH /api/v1/webhooks/{id}`, `DELETE /api/v1/webhooks/{id}` — Gestão de webhooks com proteção anti-SSRF (`admin`/`editor`)
- `GET /api/v1/alerts` — Histórico paginado de envios de alerta por departamento

## Worker ARQ

```bash
uv run arq app.worker.WorkerSettings
```
