# Folio Web

Interface minimalista em React + TypeScript + Tailwind CSS para a plataforma **Folio**.

## Desenvolvimento local

```bash
cp .env.example .env
npm ci
npm run dev
```

A aplicação roda em `http://localhost:5173` apontando para `VITE_API_URL` (padrão `http://localhost:8000`).

## Verificação e build

```bash
npx tsc --noEmit
npm run build
```
