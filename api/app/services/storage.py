"""Cliente S3/MinIO (boto3). Chamadas bloqueantes são delegadas a threads."""

import asyncio
from functools import lru_cache
from typing import Any, BinaryIO
from urllib.parse import quote

import boto3
from botocore.client import BaseClient
from botocore.config import Config
from botocore.exceptions import ClientError

from app.core.config import settings


def _make_client(endpoint_url: str) -> BaseClient:
    return boto3.client(
        "s3",
        endpoint_url=endpoint_url,
        aws_access_key_id=settings.s3_access_key,
        aws_secret_access_key=settings.s3_secret_key,
        region_name=settings.s3_region,
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            connect_timeout=settings.health_check_timeout_seconds,
            read_timeout=30,
            retries={"max_attempts": 2, "mode": "standard"},
        ),
    )


class StorageService:
    def __init__(self, bucket: str | None = None) -> None:
        self.bucket = bucket or settings.s3_bucket
        self._client = _make_client(settings.s3_endpoint_url)
        # Presigned URLs são assinadas com o host que o cliente final acessa.
        self._public_client = (
            _make_client(settings.s3_public_endpoint_url)
            if settings.s3_public_endpoint_url
            and settings.s3_public_endpoint_url != settings.s3_endpoint_url
            else self._client
        )

    # ---------------------------------------------------------------- bucket
    async def bucket_exists(self) -> bool:
        try:
            await asyncio.to_thread(self._client.head_bucket, Bucket=self.bucket)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchBucket", "NotFound"}:
                return False
            raise
        return True

    async def ensure_bucket(self) -> None:
        if not await self.bucket_exists():
            try:
                await asyncio.to_thread(self._client.create_bucket, Bucket=self.bucket)
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") not in {
                    "BucketAlreadyOwnedByYou",
                    "BucketAlreadyExists",
                }:
                    raise

    async def check(self) -> None:
        """Usado pelo readiness: falha se o bucket não estiver acessível."""
        await asyncio.to_thread(self._client.head_bucket, Bucket=self.bucket)

    # ---------------------------------------------------------------- objects
    async def put_object(
        self, key: str, body: BinaryIO, content_type: str, metadata: dict[str, str] | None = None
    ) -> None:
        body.seek(0)
        await asyncio.to_thread(
            self._client.put_object,
            Bucket=self.bucket,
            Key=key,
            Body=body,
            ContentType=content_type,
            Metadata=metadata or {},
        )

    async def get_object_bytes(self, key: str) -> bytes:
        def _get() -> bytes:
            response = self._client.get_object(Bucket=self.bucket, Key=key)
            body = response["Body"]
            try:
                return body.read()
            finally:
                body.close()

        return await asyncio.to_thread(_get)

    async def delete_object(self, key: str) -> None:
        await asyncio.to_thread(self._client.delete_object, Bucket=self.bucket, Key=key)

    async def object_exists(self, key: str) -> bool:
        try:
            await asyncio.to_thread(self._client.head_object, Bucket=self.bucket, Key=key)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
                return False
            raise
        return True

    def presigned_get_url(
        self,
        key: str,
        expires_in: int,
        filename: str | None = None,
        content_type: str | None = None,
    ) -> str:
        params: dict[str, Any] = {"Bucket": self.bucket, "Key": key}
        if filename:
            params["ResponseContentDisposition"] = _content_disposition(filename)
        if content_type:
            params["ResponseContentType"] = content_type
        return self._public_client.generate_presigned_url(
            "get_object", Params=params, ExpiresIn=expires_in
        )

    async def empty_bucket(self) -> None:
        """Remove todos os objetos (apenas para testes/ambientes efêmeros)."""

        def _empty() -> None:
            paginator = self._client.get_paginator("list_objects_v2")
            for page in paginator.paginate(Bucket=self.bucket):
                objects = [{"Key": o["Key"]} for o in page.get("Contents", [])]
                if objects:
                    self._client.delete_objects(Bucket=self.bucket, Delete={"Objects": objects})

        await asyncio.to_thread(_empty)


def _content_disposition(filename: str) -> str:
    ascii_name = filename.encode("ascii", "ignore").decode() or "download"
    ascii_name = ascii_name.replace('"', "")
    return f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}"


@lru_cache
def get_storage() -> StorageService:
    return StorageService()
