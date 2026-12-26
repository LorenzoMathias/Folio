"""Provedores plugáveis de embeddings locais (384 dimensões)."""

import asyncio
import hashlib
import math
import re
import struct
import unicodedata
from functools import lru_cache
from typing import Protocol

from app.core.config import settings

EMBEDDING_DIM = 384
_TOKEN_RE = re.compile(r"[a-z0-9]{2,}")


class EmbeddingProvider(Protocol):
    """Interface para geração de embeddings de passagens e consultas."""

    dimensions: int

    async def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    async def embed_query(self, query: str) -> list[float]: ...


def _is_e5_model(model_name: str) -> bool:
    lowered = model_name.lower()
    return "e5-" in lowered or "/e5" in lowered


class FastEmbedProvider:
    """Provedor local em CPU via `fastembed` (padrão `intfloat/multilingual-e5-small`)."""

    def __init__(
        self,
        model_name: str | None = None,
        dimensions: int = EMBEDDING_DIM,
        cache_dir: str | None = None,
    ) -> None:
        self.model_name = model_name or settings.embedding_model
        self.dimensions = dimensions
        self.cache_dir = cache_dir if cache_dir is not None else settings.fastembed_cache_path
        self._use_e5_prefix = _is_e5_model(self.model_name)
        self._model = None

    def _get_model(self):
        if self._model is None:
            from fastembed import TextEmbedding  # noqa: PLC0415

            kwargs: dict[str, str] = {}
            if self.cache_dir:
                kwargs["cache_dir"] = self.cache_dir
            self._model = TextEmbedding(model_name=self.model_name, **kwargs)
        return self._model

    def _encode_sync(self, items: list[str]) -> list[list[float]]:
        model = self._get_model()
        vectors = [vec.astype(float).tolist() for vec in model.embed(items)]
        for vec in vectors:
            if len(vec) != self.dimensions:
                raise RuntimeError(
                    f"embedding model '{self.model_name}' produced {len(vec)} dims, "
                    f"expected {self.dimensions}"
                )
        return vectors

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        prepared = [f"passage: {t}" for t in texts] if self._use_e5_prefix else list(texts)
        return await asyncio.to_thread(self._encode_sync, prepared)

    async def embed_query(self, query: str) -> list[float]:
        prepared = f"query: {query}" if self._use_e5_prefix else query
        vectors = await asyncio.to_thread(self._encode_sync, [prepared])
        return vectors[0]


def _normalize_for_tokens(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _extract_features(text: str) -> list[str]:
    """Extrai tokens e radicais/trigramas para capturar similaridade léxica/morfológica
    de forma determinística e offline."""
    normalized = _normalize_for_tokens(text)
    tokens = _TOKEN_RE.findall(normalized)
    features: list[str] = []
    for tok in tokens:
        features.append(f"w:{tok}")
        if len(tok) >= 4:
            features.append(f"p4:{tok[:4]}")
        if len(tok) >= 5:
            for idx in range(len(tok) - 2):
                features.append(f"g3:{tok[idx : idx + 3]}")
    if not features:
        features.append(f"raw:{normalized.strip()}")
    return features


class DeterministicEmbeddingProvider:
    """Provedor determinístico L2-normalizado de 384 dimensões para testes rápidos/offline.

    Usa feature hashing assinado sobre tokens, prefixos e trigramas de caracteres, garantindo:
    1) Determinismo exato (mesmo texto -> mesmo vetor unitário de 384 dims);
    2) Similaridade cosseno alta entre textos que compartilham conceitos/radicais;
    3) Zero rede e execução sub-milissegundo em `pytest`/CI.
    """

    def __init__(self, dimensions: int = EMBEDDING_DIM) -> None:
        self.dimensions = dimensions

    def _embed_one(self, text: str) -> list[float]:
        vec = [0.0] * self.dimensions
        for feature in _extract_features(text):
            digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=16).digest()
            idx1, idx2, sign_bits, weight_raw = struct.unpack("<IIII", digest)
            weight = 1.0 + (weight_raw % 1000) / 4000.0
            s1 = 1.0 if (sign_bits & 1) else -1.0
            s2 = 1.0 if (sign_bits & 2) else -1.0
            vec[idx1 % self.dimensions] += s1 * weight
            vec[idx2 % self.dimensions] += s2 * (weight * 0.5)

        norm = math.sqrt(sum(v * v for v in vec))
        if norm == 0.0:
            vec[0] = 1.0
            return vec
        return [v / norm for v in vec]

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._embed_one(t) for t in texts]

    async def embed_query(self, query: str) -> list[float]:
        return self._embed_one(query)


@lru_cache
def get_embedding_provider() -> EmbeddingProvider:
    if settings.embedding_provider == "deterministic":
        return DeterministicEmbeddingProvider(dimensions=settings.embedding_dimensions)
    return FastEmbedProvider(
        model_name=settings.embedding_model,
        dimensions=settings.embedding_dimensions,
    )
