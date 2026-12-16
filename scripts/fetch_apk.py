#!/usr/bin/env python3
"""Pure-Python APK downloader (Google Play primary, APKPure fallback).

Uses only the Python 3 standard library so it runs on any Linux x86_64/arm64
(glibc or musl) environment without external binaries such as apkeep.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import gzip
import json
import os
import pathlib
import re
import shutil
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any

DEFAULT_APP_ID = "com.bandainamcoent.idolmaster_gakuen"
DEFAULT_LOCALE = "ja_JP"
DEFAULT_TIMEZONE = "UTC+9"
DEFAULT_DEVICE_PROFILE = pathlib.Path(__file__).resolve().parent / "device_px_9a.json"

PLAY_BASE_URL = "https://android.clients.google.com"
PLAY_CLIENT_SIG = "38918a453d07199354f8b19af05ec6562ced5788"
PLAY_CALLER_SIG = "38918a453d07199354f8b19af05ec6562ced5788"
PLAY_ANDROID_GMS = "com.google.android.gms"
PLAY_GMS_AUTH_VERSION = "19629032"
PLAY_DFE_TARGETS = (
    "CAESN/qigQYC2AMBFfUbyA7SM5Ij/CvfBoIDgxHqGP8R3xzIBvoQtBKFDZ4HAY4FrwSVMasH"
    "BO0O2Q8akgYRAQECAQO7AQEpKZ0CnwECAwRrAQYBr9PPAoK7sQMBAQMCBAkIDAgBAwEDBAIC"
    "BAUZEgMEBAMLAQEBBQEBAcYBARYED+cBfS8CHQEKkAEMMxcBIQoUDwYHIjd3DQ4MFk0JWGYZ"
    "EREYAQOLAYEBFDMIEYMBAgICAgICOxkCD18LGQKEAcgDBIQBAgGLARkYCy8oBTJlBCUocxQn"
    "0QUBDkkGxgNZQq0BZSbeAmIDgAEBOgGtAaMCDAOQAZ4BBIEBKUtQUYYBQscDDxPSARA1oAEH"
    "AWmnAsMB2wFyywGLAxol+wImlwOOA80CtwN26A0WjwJVbQEJPAH+BRDeAfkHK/ABASEBCSAa"
    "HQemAzkaRiu2Ad8BdXeiAwEBGBUBBN4LEIABK4gB2AFLfwECAdoENq0CkQGMBsIBiQEtiwGg"
    "A1zyAUQ4uwS8AwhsvgPyAcEDF27vApsBHaICGhl3GSKxAR8MC6cBAgItmQYG9QIeywLvAeYB"
    "DArLAh8HASI4ELICDVmVBgsY/gHWARtcAsMBpALiAdsBA7QBpAJmIArpByn0AyAKBwHTARIH"
    "AX8D+AMBcRIBBbEDmwUBMacCHAciNp0BAQF0OgQLJDuSAh54kwFSP0eeAQQ4M5EBQgMEmwFX"
    "ywFo0gFyWwMcapQBBugBPUW2AVgBKmy3AR6PAbMBGQxrUJECvQR+8gFoWDsYgQNwRSczBRXQ"
    "AgtRswEW0ALMAREYAUEBIG6yATYCRE8OxgER8gMBvQEDRkwLc8MBTwHZAUOnAXiiBakDIbYB"
    "NNcCIUmuArIBSakBrgFHKs0EgwV/G3AD0wE6LgECtQJ4xQFwFbUCjQPkBS6vAQqEAUZF3QIM"
    "9wEhCoYCQhXsBCyZArQDugIziALWAdIBlQHwBdUErQE6qQaSA4EEIvYBHir9AQVLmgMCApsC"
    "KAwHuwgrENsBAjNYswEVmgIt7QJnN4wDEnta+wGfAcUBxgEtEFXQAQWdAUAeBcwBAQM7rAEJ"
    "ATJ0LENrdh73A6UBhAE+qwEeASxLZUMhDREuH0CGARbd7K0GlQo"
)
PLAY_DFE_PHENOTYPE = (
    "H4sIAAAAAAAAAB3OO3KjMAAA0KRNuWXukBkBQkAJ2MhgAZb5u2GCwQZbCH_EJ77QHmgvtDtb"
    "v-Z9_H63zXXU0NVPB1odlyGy7751Q3CitlPDvFd8lxhz3tpNmz7P92CFw73zdHU2Ie0Ad2kmR"
    "8lxhiErTFLt3RPGfJQHSDy7Clw10bg8kqf2owLokN4SecJTLoSwBnzQSd652_MOf2d1vKBNV"
    "edzg4ciPoLz2mQ8efGAgYeLou-l-PXn_7Sna1MfhHuySxt-4esulEDp8Sbq54CPPKjpANW-l"
    "kU2IZ0F92LBI-ukCKSptqeq1eXU96LD9nZfhKHdtjSWwJqUm_2r6pMHOxk01saVanmNopjX3"
    "YxQafC4iC6T55aRbC8nTI98AF_kItIQAJb5EQxnKTO7TZDWnr01HVPxelb9A2OWX6poidMWl"
    "16K54kcu_jhXw-JSBQkVcD_fPsLSZu6joIBAAA"
)

APKPURE_VERSIONS_URL = "https://api.pureapk.com/m/v3/cms/app_version?hl=en-US&package_name="
APKPURE_DOWNLOAD_RE = re.compile(
    r"(X?APKJ)..(https?://(?:www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b(?:[-a-zA-Z0-9()@:%_+.~#?&//=]*))"
)
APKPURE_VERSION_RE = re.compile(r"([A-Za-z0-9.-]+):\([0-9a-fA-F]{40,}")


class FetchError(RuntimeError):
    """Raised when an APK download source fails."""


# ---------------------------------------------------------------------------
# Minimal Protobuf wire encoder / decoder
# ---------------------------------------------------------------------------

def _encode_varint(value: int) -> bytes:
    if value < 0:
        value &= (1 << 64) - 1
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def _pb_varint(field_num: int, value: int | bool | None) -> bytes:
    if value is None:
        return b""
    return _encode_varint((field_num << 3) | 0) + _encode_varint(int(value))


def _pb_bytes(field_num: int, value: bytes | None) -> bytes:
    if value is None:
        return b""
    return _encode_varint((field_num << 3) | 2) + _encode_varint(len(value)) + value


def _pb_str(field_num: int, value: str | None) -> bytes:
    if value is None:
        return b""
    return _pb_bytes(field_num, value.encode("utf-8"))


def _decode_varint(buf: bytes, pos: int) -> tuple[int, int]:
    shift = 0
    result = 0
    while pos < len(buf):
        b = buf[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, pos
        shift += 7
        if shift > 70:
            raise ValueError("Malformed protobuf varint")
    raise ValueError("Truncated protobuf varint")


def _skip_group(buf: bytes, pos: int, group_field: int) -> int:
    while pos < len(buf):
        tag, pos = _decode_varint(buf, pos)
        field_num = tag >> 3
        wire_type = tag & 0x07
        if wire_type == 4:
            if field_num != group_field:
                raise ValueError(f"Mismatched protobuf end-group {field_num} != {group_field}")
            return pos
        _, pos = _read_wire_value(buf, pos, field_num, wire_type)
    raise ValueError(f"Unterminated protobuf group {group_field}")


def _read_wire_value(buf: bytes, pos: int, field_num: int, wire_type: int) -> tuple[Any, int]:
    if wire_type == 0:
        return _decode_varint(buf, pos)
    if wire_type == 1:
        if pos + 8 > len(buf):
            raise ValueError("Truncated protobuf fixed64")
        return struct.unpack_from("<Q", buf, pos)[0], pos + 8
    if wire_type == 2:
        length, pos = _decode_varint(buf, pos)
        if pos + length > len(buf):
            raise ValueError("Truncated protobuf length-delimited field")
        return buf[pos : pos + length], pos + length
    if wire_type == 3:
        end_pos = _skip_group(buf, pos, field_num)
        return buf[pos:end_pos], end_pos
    if wire_type == 5:
        if pos + 4 > len(buf):
            raise ValueError("Truncated protobuf fixed32")
        return struct.unpack_from("<I", buf, pos)[0], pos + 4
    raise ValueError(f"Unsupported protobuf wire type: {wire_type}")


def pb_decode(buf: bytes) -> dict[int, list[Any]]:
    fields: dict[int, list[Any]] = {}
    pos = 0
    end = len(buf)
    while pos < end:
        tag, pos = _decode_varint(buf, pos)
        field_num = tag >> 3
        wire_type = tag & 0x07
        val, pos = _read_wire_value(buf, pos, field_num, wire_type)
        fields.setdefault(field_num, []).append(val)
    return fields


def _pb_first_bytes(fields: dict[int, list[Any]], num: int) -> bytes | None:
    vals = fields.get(num)
    if not vals or not isinstance(vals[0], (bytes, bytearray)):
        return None
    return bytes(vals[0])


def _pb_first_str(fields: dict[int, list[Any]], num: int) -> str | None:
    raw = _pb_first_bytes(fields, num)
    return raw.decode("utf-8", errors="replace") if raw is not None else None


def _pb_first_int(fields: dict[int, list[Any]], num: int) -> int | None:
    vals = fields.get(num)
    if not vals or not isinstance(vals[0], int):
        return None
    return vals[0]


# ---------------------------------------------------------------------------
# HTTP helpers
# ---------------------------------------------------------------------------

def _http_request(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    data: bytes | None = None,
    timeout: int = 30,
) -> tuple[int, dict[str, str], bytes]:
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read()
            resp_headers = {k.lower(): v for k, v in resp.headers.items()}
            if resp_headers.get("content-encoding", "").lower() == "gzip":
                body = gzip.decompress(body)
            return resp.status, resp_headers, body
    except urllib.error.HTTPError as exc:
        body = exc.read()
        resp_headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
        if resp_headers.get("content-encoding", "").lower() == "gzip":
            try:
                body = gzip.decompress(body)
            except OSError:
                pass
        return exc.code, resp_headers, body


def _stream_download(
    url: str,
    dest: pathlib.Path,
    *,
    headers: dict[str, str] | None = None,
    retries: int = 3,
    timeout: int = 120,
) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    last_err: Exception | None = None

    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers or {})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if resp.status >= 400:
                    raise FetchError(f"HTTP {resp.status} downloading {dest.name}")
                total = 0
                with open(part, "wb") as fh:
                    while True:
                        chunk = resp.read(256 * 1024)
                        if not chunk:
                            break
                        fh.write(chunk)
                        total += len(chunk)
            if total == 0:
                raise FetchError(f"Empty response downloading {dest.name}")
            part.replace(dest)
            return total
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if part.exists():
                part.unlink(missing_ok=True)
            if attempt < retries:
                print(
                    f"Download failed for {dest.name} (attempt {attempt}/{retries}): {exc}; retrying...",
                    file=sys.stderr,
                )
                time.sleep(2 * attempt)

    raise FetchError(f"Failed to download {dest.name} after {retries} attempts: {last_err}")


def _parse_kv_reply(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in text.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            out[k.strip().lower()] = v.strip()
    return out


# ---------------------------------------------------------------------------
# Google Play FDFE client
# ---------------------------------------------------------------------------

@dataclass
class PlayDownloadInfo:
    version_code: int
    version_string: str | None
    main_url: str
    splits: list[tuple[str, str]] = field(default_factory=list)
    additional_files: list[tuple[str, str]] = field(default_factory=list)
    cookies: list[tuple[str, str]] = field(default_factory=list)


class GooglePlayClient:
    def __init__(
        self,
        email: str,
        *,
        device_profile_path: pathlib.Path = DEFAULT_DEVICE_PROFILE,
        locale: str = DEFAULT_LOCALE,
        timezone: str = DEFAULT_TIMEZONE,
        aas_token: str | None = None,
        auth_token: str | None = None,
        gsf_id: int | None = None,
        device_config_token: str | None = None,
        device_checkin_consistency_token: str | None = None,
        state_file: pathlib.Path | None = None,
        accept_tos: bool = False,
    ) -> None:
        self.email = email
        self.locale = locale
        self.timezone = timezone
        self.aas_token = aas_token
        self.auth_token = auth_token
        self.gsf_id = gsf_id
        self.device_config_token = device_config_token
        self.device_checkin_consistency_token = device_checkin_consistency_token
        self.dfe_cookie: str | None = None
        self.tos_token: str | None = None
        self.state_file = state_file
        self.accept_tos_flag = accept_tos

        with open(device_profile_path, encoding="utf-8") as fh:
            self.profile: dict[str, Any] = json.load(fh)

    def _load_cached_state(self) -> None:
        if not self.state_file or not self.state_file.is_file():
            return
        try:
            data = json.loads(self.state_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return
        if data.get("device") != self.profile.get("name"):
            return
        if self.gsf_id is None and data.get("gsf_id"):
            self.gsf_id = _parse_gsf_id(str(data["gsf_id"]))
        if not self.device_config_token and data.get("device_config_token"):
            self.device_config_token = str(data["device_config_token"])
        if not self.device_checkin_consistency_token and data.get("device_checkin_consistency_token"):
            self.device_checkin_consistency_token = str(data["device_checkin_consistency_token"])

    def _save_cached_state(self) -> None:
        if not self.state_file or self.gsf_id is None:
            return
        payload = {
            "device": self.profile.get("name"),
            "gsf_id": f"{self.gsf_id:x}",
            "device_config_token": self.device_config_token,
            "device_checkin_consistency_token": self.device_checkin_consistency_token,
            "updated_at": int(time.time()),
        }
        try:
            self.state_file.parent.mkdir(parents=True, exist_ok=True)
            self.state_file.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
        except OSError as exc:
            print(f"Warning: could not persist Play device state to {self.state_file}: {exc}", file=sys.stderr)

    def _encode_device_configuration(self) -> bytes:
        dc = self.profile["device_configuration"]
        chunks = [
            _pb_varint(1, dc["touch_screen"]),
            _pb_varint(2, dc["keyboard"]),
            _pb_varint(3, dc["navigation"]),
            _pb_varint(4, dc["screen_layout"]),
            _pb_varint(5, dc["has_hard_keyboard"]),
            _pb_varint(6, dc["has_five_way_navigation"]),
            _pb_varint(7, dc["screen_density"]),
            _pb_varint(8, dc["gl_es_version"]),
        ]
        for lib in dc["system_shared_library"]:
            chunks.append(_pb_str(9, lib))
        for feat in dc["system_available_feature"]:
            chunks.append(_pb_str(10, feat))
        for abi in dc["native_platform"]:
            chunks.append(_pb_str(11, abi))
        chunks.append(_pb_varint(12, dc["screen_width"]))
        chunks.append(_pb_varint(13, dc["screen_height"]))
        for loc in dc["system_supported_locale"]:
            chunks.append(_pb_str(14, loc))
        for ext in dc["gl_extension"]:
            chunks.append(_pb_str(15, ext))
        for feat in dc["system_available_feature"]:
            df = _pb_str(1, feat) + _pb_varint(2, 0)
            chunks.append(_pb_bytes(26, df))
        return b"".join(chunks)

    def _encode_checkin_request(self) -> bytes:
        b = self.profile["build"]
        c = self.profile["checkin"]
        build_proto = b"".join([
            _pb_str(1, b["fingerprint"]),
            _pb_str(2, b["hardware"]),
            _pb_str(3, b["brand"]),
            _pb_str(4, b["radio"]),
            _pb_str(5, b["bootloader"]),
            _pb_str(6, b["client"]),
            _pb_varint(7, int(time.time()) // 1000),
            _pb_varint(8, b["google_services"]),
            _pb_str(9, b["device"]),
            _pb_varint(10, b["sdk_version"]),
            _pb_str(11, b["model"]),
            _pb_str(12, b["manufacturer"]),
            _pb_str(13, b["product"]),
            _pb_varint(14, False),
        ])
        checkin_proto = b"".join([
            _pb_bytes(1, build_proto),
            _pb_varint(2, 0),
            _pb_str(6, c["cell_operator"]),
            _pb_str(7, c["sim_operator"]),
            _pb_str(8, c["roaming"]),
            _pb_varint(9, 0),
        ])
        return b"".join([
            _pb_varint(2, 0),
            _pb_bytes(4, checkin_proto),
            _pb_str(6, self.locale),
            _pb_str(12, self.timezone),
            _pb_varint(14, 3),
            _pb_bytes(18, self._encode_device_configuration()),
            _pb_varint(20, 0),
        ])

    def _finsky_user_agent(self) -> str:
        b = self.profile["build"]
        v = self.profile["vending"]
        abis = ";".join(self.profile["device_configuration"]["native_platform"])
        return (
            f"Android-Finsky/{v['version_string']} ("
            f"api=3,versionCode={v['version']},sdk={b['sdk_version']},"
            f"device={b['device']},hardware={b['hardware']},product={b['product']},"
            f"platformVersionRelease={b['release']},model={b['model']},buildId={b['id']},"
            f"isWideScreen=0,supportedAbis={abis})"
        )

    def _auth_headers(self) -> dict[str, str]:
        b = self.profile["build"]
        headers = {
            "app": PLAY_ANDROID_GMS,
            "User-Agent": f"GoogleAuth/1.4 ({b['device']} {b['id']})",
        }
        if self.gsf_id is not None:
            headers["device"] = f"{self.gsf_id:x}"
        return headers

    def _default_headers(self) -> dict[str, str]:
        headers = {
            "User-Agent": self._finsky_user_agent(),
            "Accept-Language": self.locale.replace("_", "-"),
            "X-DFE-Encoded-Targets": PLAY_DFE_TARGETS,
            "X-DFE-Phenotype": PLAY_DFE_PHENOTYPE,
            "X-DFE-Client-Id": "am-android-google",
            "X-DFE-Network-Type": "4",
            "X-DFE-Content-Filters": "",
            "X-Limit-Ad-Tracking-Enabled": "false",
            "X-Ad-Id": "",
            "X-DFE-UserLanguages": self.locale,
            "X-DFE-Request-Params": "timeoutMs=4000",
        }
        if self.auth_token:
            headers["Authorization"] = f"Bearer {self.auth_token}"
        if self.gsf_id is not None:
            headers["X-DFE-Device-Id"] = f"{self.gsf_id:x}"
        if self.device_checkin_consistency_token:
            headers["X-DFE-Device-Checkin-Consistency-Token"] = self.device_checkin_consistency_token
        if self.device_config_token:
            headers["X-DFE-Device-Config-Token"] = self.device_config_token
        if self.dfe_cookie:
            headers["X-DFE-Cookie"] = self.dfe_cookie
        sim_op = self.profile["checkin"].get("sim_operator")
        if sim_op:
            headers["X-DFE-MCCMCN"] = sim_op
        return headers

    def _fdfe_request(
        self,
        endpoint: str,
        *,
        params: dict[str, str] | None = None,
        body: bytes | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> dict[int, list[Any]]:
        url = f"{PLAY_BASE_URL}/fdfe/{endpoint}"
        if params:
            url = f"{url}?{urllib.parse.urlencode(params)}"
        headers = self._default_headers()
        if extra_headers:
            headers.update(extra_headers)
        method = "POST" if body is not None else "GET"
        status, _, resp_bytes = _http_request(url, method=method, headers=headers, data=body)
        if status >= 400:
            err_msg = self._extract_server_error(resp_bytes) or resp_bytes.decode("utf-8", errors="replace")[:300]
            raise FetchError(f"Google Play /fdfe/{endpoint} failed with HTTP {status}: {err_msg}")
        wrapper = pb_decode(resp_bytes)
        server_err = self._extract_server_error_from_wrapper(wrapper)
        if server_err and 1 not in wrapper:
            raise FetchError(f"Google Play /fdfe/{endpoint} error: {server_err}")
        return wrapper

    @staticmethod
    def _extract_server_error_from_wrapper(wrapper: dict[int, list[Any]]) -> str | None:
        cmd_bytes = _pb_first_bytes(wrapper, 2)
        if not cmd_bytes:
            return None
        try:
            return _pb_first_str(pb_decode(cmd_bytes), 2)
        except ValueError:
            return None

    def _extract_server_error(self, resp_bytes: bytes) -> str | None:
        try:
            return self._extract_server_error_from_wrapper(pb_decode(resp_bytes))
        except ValueError:
            return None

    def request_aas_token(self, oauth_token: str) -> str:
        params = {
            "lang": "en",
            "google_play_services_version": PLAY_GMS_AUTH_VERSION,
            "sdk_version": "28",
            "device_country": "us",
            "Email": self.email,
            "service": "ac2dm",
            "get_accountid": "1",
            "ACCESS_TOKEN": "1",
            "callerPkg": PLAY_ANDROID_GMS,
            "add_account": "1",
            "Token": oauth_token,
            "callerSig": PLAY_CALLER_SIG,
            "droidguard_results": "null",
        }
        form_body = urllib.parse.urlencode(params).encode("utf-8")
        headers = {
            "User-Agent": "",
            "Content-Type": "application/x-www-form-urlencoded",
            "app": PLAY_ANDROID_GMS,
        }
        status, _, body = _http_request(
            f"{PLAY_BASE_URL}/auth", method="POST", headers=headers, data=form_body
        )
        reply = _parse_kv_reply(body.decode("utf-8", errors="replace"))
        token = reply.get("token")
        if status >= 400 or not token:
            err = reply.get("error") or reply.get("errordetail") or body.decode("utf-8", errors="replace")[:300]
            raise FetchError(f"Failed to exchange OAuth token for AAS token (HTTP {status}): {err}")
        self.aas_token = token
        return token

    def checkin(self) -> tuple[int, str | None]:
        req_bytes = self._encode_checkin_request()
        headers = self._auth_headers()
        headers["Content-Type"] = "application/x-protobuf"
        headers["Host"] = "android.clients.google.com"
        status, _, resp_bytes = _http_request(
            f"{PLAY_BASE_URL}/checkin", method="POST", headers=headers, data=req_bytes
        )
        if status >= 400:
            raise FetchError(f"Google Play /checkin failed with HTTP {status}")
        fields = pb_decode(resp_bytes)
        android_id = _pb_first_int(fields, 7)
        if not android_id:
            raise FetchError("Google Play /checkin response missing androidId (GSF ID)")
        self.gsf_id = android_id
        self.device_checkin_consistency_token = _pb_first_str(fields, 12)
        return self.gsf_id, self.device_checkin_consistency_token

    def upload_device_config(self) -> str:
        req_bytes = _pb_bytes(1, self._encode_device_configuration())
        wrapper = self._fdfe_request(
            "uploadDeviceConfig",
            body=req_bytes,
            extra_headers={"Content-Type": "application/x-protobuf"},
        )
        payload = pb_decode(_pb_first_bytes(wrapper, 1) or b"")
        upload_resp = pb_decode(_pb_first_bytes(payload, 28) or b"")
        token = _pb_first_str(upload_resp, 1)
        if not token:
            raise FetchError("Google Play uploadDeviceConfig response missing uploadDeviceConfigToken")
        self.device_config_token = token
        return token

    def request_auth_token(self) -> str:
        if not self.aas_token:
            raise FetchError("AAS token is required to request Google Play auth token")
        b = self.profile["build"]
        params = {
            "sdk_version": str(b["sdk_version"]),
            "Email": self.email,
            "google_play_services_version": str(b["google_services"]),
            "device_country": "us",
            "lang": "en",
            "callerSig": PLAY_CALLER_SIG,
            "app": "com.android.vending",
            "client_sig": PLAY_CLIENT_SIG,
            "callerPkg": PLAY_ANDROID_GMS,
            "Token": self.aas_token,
            "oauth2_foreground": "1",
            "token_request_options": "CAA4AVAB",
            "check_email": "1",
            "system_partition": "1",
            "service": "oauth2:https://www.googleapis.com/auth/googleplay",
        }
        if self.gsf_id is not None:
            params["androidId"] = f"{self.gsf_id:x}"

        url = f"{PLAY_BASE_URL}/auth?{urllib.parse.urlencode(params)}"
        headers = self._auth_headers()
        headers["Content-Length"] = "0"
        status, _, body = _http_request(url, method="POST", headers=headers, data=b"")
        reply = _parse_kv_reply(body.decode("utf-8", errors="replace"))
        auth = reply.get("auth")
        if status >= 400 or not auth:
            err = reply.get("error") or reply.get("errordetail") or body.decode("utf-8", errors="replace")[:300]
            raise FetchError(f"Google Play /auth failed (HTTP {status}): {err}")
        self.auth_token = auth
        return auth

    def toc(self) -> str:
        wrapper = self._fdfe_request("toc")
        payload = pb_decode(_pb_first_bytes(wrapper, 1) or b"")
        toc_bytes = _pb_first_bytes(payload, 6)
        if not toc_bytes:
            raise FetchError("Google Play /fdfe/toc response missing tocResponse")
        toc_fields = pb_decode(toc_bytes)
        tos_token = _pb_first_str(toc_fields, 7)
        tos_content = _pb_first_str(toc_fields, 3)
        if tos_token or tos_content:
            self.tos_token = tos_token
            if self.accept_tos_flag and tos_token:
                self.accept_tos()
            else:
                raise FetchError("Google Play Terms of Service acceptance required (pass --accept-tos)")
        cookie = _pb_first_str(toc_fields, 22)
        if not cookie:
            raise FetchError("Google Play /fdfe/toc response missing DFE cookie")
        self.dfe_cookie = cookie
        return cookie

    def accept_tos(self) -> None:
        if not self.tos_token:
            raise FetchError("ToS token not available")
        body = urllib.parse.urlencode({"tost": self.tos_token, "toscme": "false"}).encode("utf-8")
        self._fdfe_request(
            "acceptTos",
            body=body,
            extra_headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

    def login(self) -> None:
        self._load_cached_state()
        reused_device = self.gsf_id is not None and bool(self.device_config_token)
        if reused_device:
            print(f"Reusing cached Google Play device state (gsf_id={self.gsf_id:x}).")
        else:
            self.checkin()
            self.upload_device_config()
            self._save_cached_state()
            print(f"Completed Google Play device check-in (gsf_id={self.gsf_id:x}).")

        try:
            if not self.auth_token:
                self.request_auth_token()
            self.toc()
        except FetchError:
            if not reused_device:
                raise
            print("Cached Play device state rejected; retrying with fresh check-in...", file=sys.stderr)
            self.gsf_id = None
            self.device_config_token = None
            self.device_checkin_consistency_token = None
            self.auth_token = None
            self.checkin()
            self.upload_device_config()
            self._save_cached_state()
            self.request_auth_token()
            self.toc()

    def details(self, package_name: str) -> tuple[int, str | None]:
        wrapper = self._fdfe_request("details", params={"doc": package_name})
        payload = pb_decode(_pb_first_bytes(wrapper, 1) or b"")
        details_resp = pb_decode(_pb_first_bytes(payload, 2) or b"")
        item = pb_decode(_pb_first_bytes(details_resp, 4) or b"")
        doc_details = pb_decode(_pb_first_bytes(item, 13) or b"")
        app_details = pb_decode(_pb_first_bytes(doc_details, 1) or b"")
        version_code = _pb_first_int(app_details, 3)
        version_string = _pb_first_str(app_details, 4)
        if version_code is None:
            err = self._extract_server_error_from_wrapper(wrapper) or "missing versionCode in details response"
            raise FetchError(f"Could not read Google Play app details for {package_name}: {err}")
        return version_code, version_string

    def get_download_info(self, package_name: str, expected_version: str | None = None) -> PlayDownloadInfo:
        version_code, version_string = self.details(package_name)
        print(f"Google Play details for {package_name}: version={version_string} (code={version_code})")
        if expected_version and version_string and version_string != expected_version:
            raise FetchError(
                f"Google Play returned version {version_string!r}, expected {expected_version!r}"
            )

        purchase_wrapper = self._fdfe_request(
            "purchase",
            params={"ot": "1", "doc": package_name, "vc": str(version_code)},
            body=b"",
            extra_headers={"Content-Length": "0"},
        )
        p_payload = pb_decode(_pb_first_bytes(purchase_wrapper, 1) or b"")
        buy_resp = pb_decode(_pb_first_bytes(p_payload, 4) or b"")
        delivery_token = _pb_first_str(buy_resp, 55)
        if not delivery_token:
            perm_err = _pb_first_str(buy_resp, 53) or _pb_first_str(buy_resp, 52)
            raise FetchError(
                f"Google Play purchase failed for {package_name}: {perm_err or 'no encodedDeliveryToken'}"
            )

        delivery_wrapper = self._fdfe_request(
            "delivery",
            params={
                "ot": "1",
                "doc": package_name,
                "vc": str(version_code),
                "dtok": delivery_token,
            },
        )
        d_payload = pb_decode(_pb_first_bytes(delivery_wrapper, 1) or b"")
        delivery_resp = pb_decode(_pb_first_bytes(d_payload, 21) or b"")
        app_data_bytes = _pb_first_bytes(delivery_resp, 2)
        if not app_data_bytes:
            status_code = _pb_first_int(delivery_resp, 1)
            raise FetchError(
                f"Google Play delivery returned no appDeliveryData (status={status_code})"
            )

        app_data = pb_decode(app_data_bytes)
        main_url = _pb_first_str(app_data, 3)
        if not main_url:
            raise FetchError("Google Play delivery returned no main APK downloadUrl")

        cookies: list[tuple[str, str]] = []
        for raw_cookie in app_data.get(5, []):
            if isinstance(raw_cookie, (bytes, bytearray)):
                cf = pb_decode(bytes(raw_cookie))
                cname = _pb_first_str(cf, 1)
                cval = _pb_first_str(cf, 2)
                if cname and cval:
                    cookies.append((cname, cval))

        splits: list[tuple[str, str]] = []
        for raw_split in app_data.get(15, []):
            if isinstance(raw_split, (bytes, bytearray)):
                sf = pb_decode(bytes(raw_split))
                sname = _pb_first_str(sf, 1)
                surl = _pb_first_str(sf, 5)
                if sname and surl:
                    splits.append((sname, surl))

        additional_files: list[tuple[str, str]] = []
        for raw_file in app_data.get(4, []):
            if isinstance(raw_file, (bytes, bytearray)):
                ff = pb_decode(bytes(raw_file))
                ftype = _pb_first_int(ff, 1)
                fvc = _pb_first_int(ff, 2)
                furl = _pb_first_str(ff, 4)
                if ftype is not None and fvc is not None and furl:
                    prefix = "main" if ftype == 0 else "patch"
                    additional_files.append((f"{prefix}.{fvc}.{package_name}.obb", furl))

        return PlayDownloadInfo(
            version_code=version_code,
            version_string=version_string,
            main_url=main_url,
            splits=splits,
            additional_files=additional_files,
            cookies=cookies,
        )

    def download(
        self,
        package_name: str,
        output_dir: pathlib.Path,
        *,
        expected_version: str | None = None,
        include_splits: bool = True,
        include_additional_files: bool = True,
    ) -> list[pathlib.Path]:
        info = self.get_download_info(package_name, expected_version=expected_version)
        dl_headers = {"User-Agent": f"AndroidDownloadManager/{self.profile['build']['release']}"}
        if info.cookies:
            dl_headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in info.cookies)

        target_dir = output_dir / package_name
        target_dir.mkdir(parents=True, exist_ok=True)
        files: list[pathlib.Path] = []

        tasks: list[tuple[str, str]] = [(f"{package_name}.apk", info.main_url)]
        if include_splits:
            for split_name, split_url in info.splits:
                tasks.append((f"{package_name}.{split_name}.apk", split_url))
        if include_additional_files:
            tasks.extend(info.additional_files)

        def _fetch_one(item: tuple[str, str]) -> pathlib.Path:
            filename, url = item
            dest = target_dir / filename
            print(f"Downloading {filename} from Google Play...", flush=True)
            size = _stream_download(url, dest, headers=dl_headers)
            print(f"  Saved {filename} ({size / (1024 * 1024):.2f} MB)", flush=True)
            return dest

        with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(tasks))) as pool:
            futures = [pool.submit(_fetch_one, item) for item in tasks]
            for fut in futures:
                files.append(fut.result())

        return files


# ---------------------------------------------------------------------------
# APKPure fallback client
# ---------------------------------------------------------------------------

class APKPureClient:
    USER_AGENT = "Dalvik/2.1.0 (Linux; U; Android 15; Pixel 9a Build/BD4A.250405.003)"

    def __init__(self, abis: str = "arm64-v8a,armeabi-v7a,armeabi,x86,x86_64") -> None:
        self.headers = {
            "User-Agent": self.USER_AGENT,
            "x-cv": "3172501",
            "x-sv": "29",
            "x-abis": abis,
            "x-gp": "1",
        }

    def _fetch_versions_blob(self, package_name: str) -> str:
        url = f"{APKPURE_VERSIONS_URL}{urllib.parse.quote(package_name, safe='')}"
        status, _, body = _http_request(url, headers=self.headers, timeout=30)
        if status != 200:
            raise FetchError(f"APKPure metadata request failed with HTTP {status}")
        return body.decode("latin-1")

    def list_versions(self, package_name: str) -> list[str]:
        blob = self._fetch_versions_blob(package_name)
        return sorted(set(APKPURE_VERSION_RE.findall(blob)))

    def resolve_download(self, package_name: str, version: str | None = None) -> tuple[str, str]:
        blob = self._fetch_versions_blob(package_name)
        if version:
            pattern = re.compile(
                rf"[^0-9]{re.escape(version)}:.*?" + APKPURE_DOWNLOAD_RE.pattern,
                re.DOTALL,
            )
            match = pattern.search(blob)
        else:
            match = APKPURE_DOWNLOAD_RE.search(blob)

        if not match:
            avail = sorted(set(APKPURE_VERSION_RE.findall(blob)))
            if version:
                raise FetchError(
                    f"APKPure does not have {package_name} version {version} yet "
                    f"(available: {', '.join(avail) or 'none'})"
                )
            raise FetchError(f"Could not find APKPure download URL for {package_name}")

        kind, url = match.group(1), match.group(2)
        ext = "xapk" if kind == "XAPKJ" else "apk"
        return ext, url

    def download(
        self,
        package_name: str,
        output_dir: pathlib.Path,
        *,
        version: str | None = None,
    ) -> pathlib.Path:
        ext, url = self.resolve_download(package_name, version=version)
        filename = f"{package_name}.{ext}"
        dest = output_dir / filename
        print(f"Downloading {package_name} ({version or 'latest'}) from APKPure -> {filename}...")
        size = _stream_download(url, dest, headers={"User-Agent": self.USER_AGENT})
        print(f"  Saved {filename} ({size / (1024 * 1024):.2f} MB)")
        return dest


# ---------------------------------------------------------------------------
# CLI & orchestration
# ---------------------------------------------------------------------------

def _parse_gsf_id(raw: str | None) -> int | None:
    if not raw or not raw.strip():
        return None
    val = raw.strip()
    if val.lower().startswith("0x"):
        return int(val, 16)
    if re.fullmatch(r"[0-9a-fA-F]+", val) and re.search(r"[a-fA-F]", val):
        return int(val, 16)
    # GSF IDs from Play are commonly stored in hex (16 chars); prefer hex if 16 chars
    if len(val) == 16 and re.fullmatch(r"[0-9a-fA-F]{16}", val):
        return int(val, 16)
    return int(val, 10)


def _record_github_output(source: str) -> None:
    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with open(gh_out, "a", encoding="utf-8") as fh:
            fh.write(f"source={source}\n")


def _clean_dir(path: pathlib.Path) -> None:
    if path.exists():
        shutil.rmtree(path)
    path.mkdir(parents=True, exist_ok=True)


def run_fetch(args: argparse.Namespace) -> int:
    out_dir = pathlib.Path(args.output_dir)
    source_mode = args.source
    state_file = pathlib.Path(args.state_file) if args.state_file else None

    def try_google_play() -> bool:
        email = (args.email or os.environ.get("PLAY_EMAIL", "")).strip()
        aas_token = (args.aas_token or os.environ.get("AAS_TOKEN", "")).strip() or None
        auth_token = (args.auth_token or os.environ.get("PLAY_AUTH_TOKEN", "")).strip() or None
        if not email or (not aas_token and not auth_token):
            print("Google Play credentials (PLAY_EMAIL / AAS_TOKEN) are not set.", file=sys.stderr)
            return False

        _clean_dir(out_dir)
        client = GooglePlayClient(
            email=email,
            device_profile_path=pathlib.Path(args.device_profile),
            locale=args.locale,
            timezone=args.timezone,
            aas_token=aas_token,
            auth_token=auth_token,
            gsf_id=_parse_gsf_id(os.environ.get("GSF_ID")),
            device_config_token=os.environ.get("DEVICE_CONFIG_TOKEN") or None,
            device_checkin_consistency_token=os.environ.get("DEVICE_CHECKIN_TOKEN") or None,
            state_file=state_file,
            accept_tos=args.accept_tos,
        )
        try:
            client.login()
            files = client.download(
                args.app_id,
                out_dir,
                expected_version=args.version,
                include_splits=True,
                include_additional_files=True,
            )
            if not files:
                raise FetchError("Google Play download produced no files")
            _record_github_output("google-play")
            print(f"Fetched {args.app_id} ({args.version}) from google-play.")
            return True
        except Exception as exc:  # noqa: BLE001
            print(f"Google Play fetch failed: {exc}", file=sys.stderr)
            return False

    def try_apkpure() -> None:
        _clean_dir(out_dir)
        client = APKPureClient()
        client.download(args.app_id, out_dir, version=args.version)
        _record_github_output("apk-pure")
        print(f"Fetched {args.app_id} ({args.version}) from apk-pure.")

    if source_mode == "google-play":
        if not try_google_play():
            return 1
        return 0
    if source_mode == "apk-pure":
        try:
            try_apkpure()
            return 0
        except FetchError as exc:
            print(f"APKPure fetch failed: {exc}", file=sys.stderr)
            return 1
    if source_mode == "auto":
        if try_google_play():
            return 0
        print("Falling back to APKPure...", file=sys.stderr)
        try:
            try_apkpure()
            return 0
        except FetchError as exc:
            print(f"APKPure fallback failed: {exc}", file=sys.stderr)
            return 1

    print(f"Unsupported source: {source_mode}", file=sys.stderr)
    return 1


def run_auth(args: argparse.Namespace) -> int:
    client = GooglePlayClient(
        email=args.email,
        device_profile_path=pathlib.Path(args.device_profile),
    )
    try:
        aas = client.request_aas_token(args.oauth_token)
    except FetchError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    print("AAS Token:", file=sys.stderr)
    print(aas)
    return 0


def run_list_versions(args: argparse.Namespace) -> int:
    client = APKPureClient()
    versions = client.list_versions(args.app_id)
    print(f"Versions available for {args.app_id} on APKPure:")
    print(f"| {', '.join(versions)}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Pure-Python APK fetcher (Google Play + APKPure fallback)")
    sub = parser.add_subparsers(dest="command", required=True)

    p_fetch = sub.add_parser("fetch", help="Download target APK version (Google Play primary, APKPure fallback)")
    p_fetch.add_argument("version", help="Expected app versionName (e.g. 3.7.1)")
    p_fetch.add_argument("output_dir", nargs="?", default=os.environ.get("FETCH_DIR", "raw-apk"))
    p_fetch.add_argument("--app-id", default=DEFAULT_APP_ID)
    p_fetch.add_argument(
        "--source",
        choices=("auto", "google-play", "apk-pure"),
        default=os.environ.get("FETCH_SOURCE", "auto"),
    )
    p_fetch.add_argument("--email", default=None)
    p_fetch.add_argument("--aas-token", default=None)
    p_fetch.add_argument("--auth-token", default=None)
    p_fetch.add_argument("--locale", default=os.environ.get("PLAY_LOCALE", DEFAULT_LOCALE))
    p_fetch.add_argument("--timezone", default=os.environ.get("PLAY_TIMEZONE", DEFAULT_TIMEZONE))
    p_fetch.add_argument("--state-file", default=os.environ.get("PLAY_STATE_FILE", ""))
    p_fetch.add_argument("--device-profile", default=str(DEFAULT_DEVICE_PROFILE))
    p_fetch.add_argument(
        "--accept-tos",
        action="store_true",
        default=os.environ.get("ACCEPT_TOS", "").lower() in ("1", "true", "yes"),
    )
    p_fetch.set_defaults(func=run_fetch)

    p_auth = sub.add_parser("auth", help="Exchange a one-time Google OAuth token (oauth2_4/...) for an AAS token")
    p_auth.add_argument("--email", required=True)
    p_auth.add_argument("--oauth-token", required=True)
    p_auth.add_argument("--device-profile", default=str(DEFAULT_DEVICE_PROFILE))
    p_auth.set_defaults(func=run_auth)

    p_list = sub.add_parser("list-versions", help="List available versions on APKPure")
    p_list.add_argument("--app-id", default=DEFAULT_APP_ID)
    p_list.set_defaults(func=run_list_versions)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
