# Folio API

Backend da plataforma **Folio** construído com Python 3.12+, FastAPI, SQLAlchemy 2.0 (async), Alembic, PostgreSQL 16 + `pgvector`, Redis e MinIO/S3.

## Endpoints principais (Fase 1)

- `GET /health/live` — Liveness probe
- `GET /health/ready` — Readiness probe (PostgreSQL, Redis e MinIO)
- `POST /api/v1/auth/register` — Cadastro de usuário
- `POST /api/v1/auth/login` — Autenticação JWT Bearer
- `GET /api/v1/auth/me` — Perfil do usuário autenticado
- `GET /api/v1/departments` e `POST /api/v1/departments` — Gestão de departamentos
- `POST /api/v1/documents` — Upload (`PDF`, `DOCX`, `MD`) com validação de tamanho/assinatura, deduplicação SHA-256 por departamento e envio ao MinIO
- `GET /api/v1/documents` — Listagem paginada com filtros e isolamento RBAC por departamento
- `GET /api/v1/documents/{id}` — Detalhes do documento
- `GET /api/v1/documents/{id}/download` — Geração de Presigned URL temporária
- `DELETE /api/v1/documents/{id}` — Remoção no MinIO e no PostgreSQL
