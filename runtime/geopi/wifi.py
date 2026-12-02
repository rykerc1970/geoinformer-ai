from __future__ import annotations

import re
import shutil
import subprocess

NMCLI_TIMEOUT_S = 25


class WifiError(RuntimeError):
    """Raised for a failed or invalid Wi-Fi operation. Messages never contain passwords."""


def _split_terse(line: str) -> list[str]:
    """Split an `nmcli -t` line on unescaped colons and unescape the fields."""
    parts: list[str] = []
    cur: list[str] = []
    i = 0
    while i < len(line):
        ch = line[i]
        if ch == "\\" and i + 1 < len(line):
            cur.append(line[i + 1])
            i += 2
            continue
        if ch == ":":
            parts.append("".join(cur))
            cur = []
        else:
            cur.append(ch)
        i += 1
    parts.append("".join(cur))
    return parts


def _nmcli(args: list[str], timeout: int = NMCLI_TIMEOUT_S) -> str:
    exe = shutil.which("nmcli")
    if exe is None:
        raise WifiError("NetworkManager (nmcli) is not installed on this host.")
    try:
        proc = subprocess.run([exe, *args], capture_output=True, text=True, timeout=timeout, check=False)
    except subprocess.TimeoutExpired as exc:
        raise WifiError("nmcli timed out.") from exc
    if proc.returncode != 0:
        msg = (proc.stderr or proc.stdout or "nmcli failed").strip().splitlines()
        raise WifiError(msg[0][:200] if msg else "nmcli failed")
    return proc.stdout


def _wifi_interface() -> str | None:
    out = _nmcli(["-t", "-f", "DEVICE,TYPE", "dev"])
    for line in out.splitlines():
        f = _split_terse(line)
        if len(f) >= 2 and f[1] == "wifi":
            return f[0]
    return None


def _saved_profiles(active_names: set[str]) -> list[dict]:
    out = _nmcli(["-t", "-f", "NAME,TYPE,AUTOCONNECT,AUTOCONNECT-PRIORITY", "con", "show"])
    profiles = []
    for line in out.splitlines():
        f = _split_terse(line)
        if len(f) < 4 or f[1] not in ("802-11-wireless", "wifi"):
            continue
        try:
            ssid = _nmcli(["-g", "802-11-wireless.ssid", "con", "show", "id", f[0]]).strip()
        except WifiError:
            ssid = f[0]
        try:
            prio = int(f[3])
        except ValueError:
            prio = 0
        profiles.append(
            {
                "name": f[0],
                "ssid": ssid or f[0],
                "autoconnect": f[2].lower() == "yes",
                "priority": prio,
                "in_use": f[0] in active_names,
            }
        )
    return profiles


def get_status(scan: bool = False) -> dict:
    payload: dict = {
        "available": False,
        "interface": "",
        "connected": False,
        "ssid": None,
        "ip_address": None,
        "signal_percent": None,
        "frequency_mhz": None,
        "networks": [],
        "saved_networks": [],
        "error": None,
    }
    try:
        iface = _wifi_interface()
        if iface is None:
            payload["error"] = "No Wi-Fi interface found."
            return payload
        payload["available"] = True
        payload["interface"] = iface
        ip_out = _nmcli(["-g", "IP4.ADDRESS", "dev", "show", iface]).strip().splitlines()
        if ip_out:
            payload["ip_address"] = ip_out[0].split("/")[0] or None
        list_args = ["-t", "-f", "IN-USE,SSID,SIGNAL,FREQ,SECURITY", "dev", "wifi", "list", "ifname", iface,
                     "--rescan", "yes" if scan else "no"]
        seen: dict[str, dict] = {}
        for line in _nmcli(list_args, timeout=40 if scan else NMCLI_TIMEOUT_S).splitlines():
            f = _split_terse(line)
            if len(f) < 5 or not f[1]:
                continue
            in_use = f[0].strip() == "*"
            try:
                sig = int(f[2])
            except ValueError:
                sig = 0
            net = {"ssid": f[1], "signal": sig, "security": f[4] or "open", "in_use": in_use}
            if in_use:
                payload.update(
                    connected=True,
                    ssid=f[1],
                    signal_percent=sig,
                    frequency_mhz=int(re.sub(r"\D", "", f[3]) or 0) or None,
                )
            prev = seen.get(f[1])
            if prev is None or in_use or (not prev["in_use"] and sig > prev["signal"]):
                seen[f[1]] = net
        payload["networks"] = sorted(seen.values(), key=lambda n: (not n["in_use"], -n["signal"]))
        active = {
            _split_terse(l)[0]
            for l in _nmcli(["-t", "-f", "NAME,TYPE", "con", "show", "--active"]).splitlines()
            if l
        }
        payload["saved_networks"] = _saved_profiles(active)
        if not payload["connected"] and payload["ip_address"]:
            payload["connected"] = True
    except WifiError as exc:
        payload["error"] = str(exc)
    return payload


def _clean(value: str | None, field: str, max_len: int = 64) -> str:
    v = (value or "").strip()
    if not v or len(v) > max_len or "\x00" in v or v.startswith("-"):
        raise WifiError(f"Invalid {field}.")
    return v


def connect(ssid: str | None, password: str | None, profile_name: str | None, hidden: bool, autoconnect: bool) -> dict:
    iface = _wifi_interface()
    if iface is None:
        raise WifiError("No Wi-Fi interface found.")
    if profile_name:
        _nmcli(["con", "up", "id", _clean(profile_name, "profile name")], timeout=45)
    else:
        args = ["dev", "wifi", "connect", _clean(ssid, "SSID", 32)]
        if password:
            if len(password) < 8 or len(password) > 63:
                raise WifiError("Wi-Fi password must be 8 to 63 characters.")
            args += ["password", password]
        args += ["ifname", iface]
        if hidden:
            args += ["hidden", "yes"]
        _nmcli(args, timeout=45)
        if not autoconnect:
            try:
                _nmcli(["con", "modify", "id", ssid.strip(), "connection.autoconnect", "no"])
            except WifiError:
                pass
    return get_status(scan=False)


def update_saved(profile_name: str, ssid: str | None, password: str | None,
                 autoconnect: bool | None, priority: int | None) -> dict:
    name = _clean(profile_name, "profile name")
    args = ["con", "modify", "id", name]
    if ssid:
        args += ["802-11-wireless.ssid", _clean(ssid, "SSID", 32)]
    if password:
        if len(password) < 8 or len(password) > 63:
            raise WifiError("Wi-Fi password must be 8 to 63 characters.")
        args += ["wifi-sec.key-mgmt", "wpa-psk", "wifi-sec.psk", password]
    if autoconnect is not None:
        args += ["connection.autoconnect", "yes" if autoconnect else "no"]
    if priority is not None:
        args += ["connection.autoconnect-priority", str(int(priority))]
    if len(args) > 4:
        _nmcli(args)
    return get_status(scan=False)


def delete_saved(profile_name: str) -> dict:
    name = _clean(profile_name, "profile name")
    status = get_status(scan=False)
    for p in status.get("saved_networks", []):
        if p["name"] == name and p["in_use"]:
            raise WifiError("Refusing to delete the active connection; connect to another network first.")
    _nmcli(["con", "delete", "id", name])
    return get_status(scan=False)
