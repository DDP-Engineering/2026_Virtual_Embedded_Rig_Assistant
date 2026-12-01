"""Certificates of a secured profile (spec REQ-DATA-cc17ab09 section 6).

`load` checks, before any connection, the pinned server certificate, the client application certificate and its
private key: readable regular files inside the working directory, a certificate in its validity period with a
SubjectAltName URI, an unencrypted PEM key that matches it. Results carry subjects and SHA-256 thumbprints only; the
key's bytes go to asyncua through the file path and are never kept, printed or written here (REQ-SEC-639492da).
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import workspace
from .profile import Security
from .report import refused

LIMIT_BYTES = 64 * 1024
POLICY_URIS = {
    "None": "http://opcfoundation.org/UA/SecurityPolicy#None",
    "Basic256Sha256": "http://opcfoundation.org/UA/SecurityPolicy#Basic256Sha256",
    "Aes128_Sha256_RsaOaep": "http://opcfoundation.org/UA/SecurityPolicy#Aes128_Sha256_RsaOaep",
    "Aes256_Sha256_RsaPss": "http://opcfoundation.org/UA/SecurityPolicy#Aes256_Sha256_RsaPss",
}
MODE_NUMBERS = {"None": 1, "Sign": 2, "SignAndEncrypt": 3}
MODE_NAMES = {number: name for name, number in MODE_NUMBERS.items()}


@dataclass(frozen=True)
class Plan:
    """The checked security of a run; paths are resolved workbench files."""

    policy: str
    mode: str
    server_certificate: Path | None = None
    server_sha256: str = ""
    client_certificate: Path | None = None
    client_sha256: str = ""
    client_subject: str = ""
    client_uri: str = ""
    client_key: Path | None = None
    # The checked DER bytes handed to asyncua: it would take a file's format from its extension.
    server_der: bytes = b""
    client_der: bytes = b""

    @property
    def secure(self) -> bool:
        return self.policy != "None"

    def summary(self) -> dict[str, Any]:
        shown: dict[str, Any] = {"policy": self.policy, "mode": self.mode}
        if self.secure:
            shown["serverCertificateSha256"] = self.server_sha256
            shown["clientCertificate"] = {"subject": self.client_subject, "sha256": self.client_sha256, "applicationUri": self.client_uri}
        return shown


def _file(cwd: Path, spelled: Path, raw: str, option: str) -> tuple[Path, bytes]:
    try:
        path = workspace.regular_file(cwd, raw, option, spelled)
        if path.stat().st_size > LIMIT_BYTES:
            raise refused("path", f"{option} '{raw[:120]}' is larger than 64 KiB.")
        return path, path.read_bytes()
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    except OSError as error:
        raise refused("path", f"{option} '{raw[:120]}' cannot be read: {error.strerror or error}.") from error


def certificate_der(data: bytes) -> bytes | None:
    """The DER bytes of a DER or PEM certificate, or None."""
    from cryptography import x509  # noqa: PLC0415
    from cryptography.hazmat.primitives import serialization  # noqa: PLC0415

    try:
        if data.lstrip().startswith(b"-----BEGIN"):
            return x509.load_pem_x509_certificate(data).public_bytes(serialization.Encoding.DER)
        x509.load_der_x509_certificate(data)
        return data
    except ValueError:
        return None


def thumbprint(der: bytes) -> str:
    return hashlib.sha256(der).hexdigest()


def load(security: Security, cwd: Path, spelled: Path) -> Plan:
    if security.policy == "None":
        return Plan("None", "None")
    from cryptography import x509  # noqa: PLC0415
    from cryptography.hazmat.primitives import serialization  # noqa: PLC0415

    server_path, server_data = _file(cwd, spelled, security.server_certificate, "security.serverCertificate")
    server_der = certificate_der(server_data)
    if server_der is None:
        raise refused("server-certificate", "security.serverCertificate is no DER or PEM X.509 certificate.")
    client_path, client_data = _file(cwd, spelled, security.client_certificate, "security.clientCertificate")
    client_der = certificate_der(client_data)
    if client_der is None:
        raise refused("client-certificate", "security.clientCertificate is no DER or PEM X.509 certificate.")
    certificate = x509.load_der_x509_certificate(client_der)
    now = datetime.now(timezone.utc)
    if not certificate.not_valid_before_utc <= now <= certificate.not_valid_after_utc:
        raise refused(
            "client-certificate",
            f"The client certificate is valid from {certificate.not_valid_before_utc:%Y-%m-%d} to {certificate.not_valid_after_utc:%Y-%m-%d}, not now.",
        )
    try:
        names = certificate.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
        uris = names.get_values_for_type(x509.UniformResourceIdentifier)
    except x509.ExtensionNotFound:
        uris = []
    if not uris:
        raise refused("client-certificate", "The client certificate has no SubjectAltName URI, which OPC UA takes as the client's application URI.")
    key_path, key_data = _file(cwd, spelled, security.client_key, "security.clientKey")
    try:
        key = serialization.load_pem_private_key(key_data, password=None)
    except TypeError as error:
        raise refused("client-key", "security.clientKey is encrypted; opcua-tool reads an unencrypted PEM key only.") from error
    except ValueError as error:
        raise refused("client-key", "security.clientKey is no PEM private key.") from error
    public = serialization.PublicFormat.SubjectPublicKeyInfo
    if key.public_key().public_bytes(serialization.Encoding.DER, public) != certificate.public_key().public_bytes(serialization.Encoding.DER, public):
        raise refused("client-certificate", "security.clientKey does not belong to security.clientCertificate.")
    del key, key_data
    return Plan(
        security.policy,
        security.mode,
        server_path,
        thumbprint(server_der),
        client_path,
        thumbprint(client_der),
        certificate.subject.rfc4514_string()[:256],
        uris[0][:256],
        key_path,
        server_der,
        client_der,
    )
