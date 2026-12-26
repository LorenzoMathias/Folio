#!/bin/sh
set -eu

echo "[folio-api] applying alembic migrations..."
alembic upgrade head

if [ "${RUN_SEED:-false}" = "true" ]; then
  echo "[folio-api] running idempotent seed..."
  python -m app.seed
fi

echo "[folio-api] starting uvicorn..."
exec uvicorn app.main:app --host 0.0.0.0 --port 8000
