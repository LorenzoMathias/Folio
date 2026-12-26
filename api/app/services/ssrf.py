"""Validação de URLs de webhook contra SSRF (IPs literais, hostnames locais e DNS)."""

import asyncio
import ipaddress
import socket
from collections.abc import Awaitable, Callable
from urllib.parse import urlsplit

from app.core.config import settings
from app.services.errors import ValidationError

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
HostResolver = Callable[[str, int], Awaitable[list[IPAddress]]]

_ALLOWED_SCHEMES = frozenset({"http", "https"})
_BLOCKED_HOSTNAMES = frozenset(
    {
        "localhost",
        "localhost.localdomain",
        "ip6-localhost",
        "ip6-loopback",
        "metadata",
        "metadata.google.internal",
        "metadata.goog",
        "0.0.0.0",  # noqa: S104
    }
)
_BLOCKED_SUFFIXES = (".localhost", ".local", ".localdomain", ".internal")


class SSRFValidationError(ValidationError):
    """URL bloqueada por política anti-SSRF."""


def is_public_ip(ip: IPAddress) -> bool:
    """Retorna True apenas se o IP for globalmente roteável (não privado/loopback/link-local)."""
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return is_public_ip(ip.ipv4_mapped)
        if ip.sixtofour is not None and not is_public_ip(ip.sixtofour):
            return False
        if ip.teredo is not None:
            server, client = ip.teredo
            if not is_public_ip(server) or not is_public_ip(client):
                return False

    return bool(
        ip.is_global
        and not ip.is_private
        and not ip.is_loopback
        and not ip.is_link_local
        and not ip.is_multicast
        and not ip.is_reserved
        and not ip.is_unspecified
    )


async def resolve_host(hostname: str, port: int) -> list[IPAddress]:
    """Resolve todos os registros A/AAAA do host sem bloquear o event loop."""

    def _lookup() -> list[IPAddress]:
        infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        addresses: list[IPAddress] = []
        seen: set[str] = set()
        for info in infos:
            raw_ip = info[4][0]
            if raw_ip in seen:
                continue
            seen.add(raw_ip)
            addresses.append(ipaddress.ip_address(raw_ip))
        return addresses

    try:
        return await asyncio.to_thread(_lookup)
    except OSError as exc:
        raise SSRFValidationError(f"could not resolve webhook host '{hostname}'") from exc


def _parse_ip_literal(hostname: str) -> IPAddress | None:
    try:
        return ipaddress.ip_address(hostname)
    except ValueError:
        return None


async def validate_webhook_url(
    url: str,
    *,
    allow_private: bool | None = None,
    resolver: HostResolver | None = None,
) -> str:
    """Valida esquema, credenciais, hostname, IP literal e resolução DNS contra SSRF."""
    parsed = urlsplit(url.strip())
    scheme = parsed.scheme.lower()
    if scheme not in _ALLOWED_SCHEMES:
        raise SSRFValidationError("webhook URL must use http or https scheme")
    if parsed.username or parsed.password:
        raise SSRFValidationError("webhook URL must not contain embedded credentials")

    hostname = (parsed.hostname or "").strip().lower().rstrip(".")
    if not hostname:
        raise SSRFValidationError("webhook URL must include a valid hostname")

    try:
        port = parsed.port or (443 if scheme == "https" else 80)
    except ValueError as exc:
        raise SSRFValidationError("webhook URL contains an invalid port") from exc

    bypass = settings.webhook_allow_private_urls if allow_private is None else allow_private
    if bypass:
        return url.strip()

    if hostname in _BLOCKED_HOSTNAMES or any(hostname.endswith(sfx) for sfx in _BLOCKED_SUFFIXES):
        raise SSRFValidationError(f"webhook host '{hostname}' is not allowed")

    ip_literal = _parse_ip_literal(hostname)
    if ip_literal is not None:
        if not is_public_ip(ip_literal):
            raise SSRFValidationError("webhook IP address must be publicly routable")
        return url.strip()

    resolve_fn = resolver or resolve_host
    resolved_ips = await resolve_fn(hostname, port)
    if not resolved_ips:
        raise SSRFValidationError(f"webhook host '{hostname}' did not resolve to any address")

    for ip in resolved_ips:
        if not is_public_ip(ip):
            raise SSRFValidationError(
                f"webhook host '{hostname}' resolves to a private or non-routable address"
            )

    return url.strip()
