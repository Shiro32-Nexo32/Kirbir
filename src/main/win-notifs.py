import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import xml.etree.ElementTree as ET

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

FRIENDLY_APPS = [
    ("whatsapp", "WhatsApp"),
    ("screensketch", "Recortes"),
    ("defender.securitycenter", "Seguridad Windows"),
    ("windows.defender", "Seguridad Windows"),
    ("immersivecontrolpanel", "Configuración"),
    ("moltorino", "Chatterino"),
    ("com.nvidia.nvapp", "NVIDIA"),
    ("nvidia", "NVIDIA"),
    ("discord", "Discord"),
    ("spotify", "Spotify"),
    ("telegram", "Telegram"),
    ("msteams", "Teams"),
    ("teams", "Teams"),
    ("slack", "Slack"),
    ("opera", "Opera"),
    ("chrome", "Chrome"),
    ("msedge", "Edge"),
    ("firefox", "Firefox"),
    ("steam", "Steam"),
    ("outlook", "Correo"),
    ("windowslive.mail", "Correo"),
    ("windowscommunicationsapps", "Correo"),
    ("vscode", "VS Code"),
    ("visual studio code", "VS Code"),
    ("antigravity", "Antigravity"),
    ("explorer", "Explorador"),
]

GENERIC_SUFFIXES = {
    "app",
    "application",
    "main",
    "client",
    "toast",
    "desktop",
    "win32",
    "default",
}

XML_BAD_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
PUBLISHER_HASH_RE = re.compile(r"_[0-9a-z]{8,}$", re.IGNORECASE)
LEADING_HEX_RE = re.compile(r"^[0-9A-Fa-f]{6,}\.")
LEADING_PREFIX_RE = re.compile(r"^(?:Microsoft|Windows|com|org|net)\.", re.IGNORECASE)


def prettify_app_name(raw_id):
    if not raw_id:
        return "Windows"
    lower = raw_id.lower()
    for needle, label in FRIENDLY_APPS:
        if needle in lower:
            return label

    candidate = raw_id
    if "!" in candidate:
        left, right = candidate.rsplit("!", 1)
        right_clean = right.strip()
        if right_clean and right_clean.lower() not in GENERIC_SUFFIXES and not right_clean.startswith("x"):
            candidate = right_clean
        else:
            candidate = left

    if "\\" in candidate or "/" in candidate:
        candidate = candidate.replace("/", "\\").rsplit("\\", 1)[-1]

    if candidate.lower().endswith(".exe"):
        candidate = candidate[:-4]

    candidate = PUBLISHER_HASH_RE.sub("", candidate)
    candidate = LEADING_HEX_RE.sub("", candidate)
    while LEADING_PREFIX_RE.match(candidate):
        stripped = LEADING_PREFIX_RE.sub("", candidate, count=1)
        if not stripped:
            break
        candidate = stripped

    if len(candidate) > 8 and candidate.endswith("Desktop"):
        candidate = candidate[:-7]

    if "." in candidate:
        parts = [p for p in candidate.split(".") if p]
        candidate = parts[-1] if parts else candidate

    candidate = candidate.replace("_", " ").strip()
    return candidate or "Windows"


def extract_toast_texts(payload):
    xml_str = payload.decode("utf-8", errors="ignore") if isinstance(payload, bytes) else str(payload)
    xml_str = XML_BAD_CHARS.sub("", xml_str).strip()
    if not xml_str:
        return []
    root = ET.fromstring(xml_str)
    texts = []
    for el in root.iter():
        tag = el.tag.split("}")[-1].lower() if isinstance(el.tag, str) else ""
        if tag == "text" and el.text and el.text.strip():
            texts.append(el.text.strip())
    return texts


def main():
    src = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db")
    if not os.path.exists(src):
        print("[]")
        return

    rows = []
    try:
        with tempfile.TemporaryDirectory(prefix="kirby_wpn_") as tmpdir:
            dst = os.path.join(tmpdir, "wpndatabase.db")
            shutil.copy2(src, dst)
            for suffix in ("-wal", "-shm"):
                side_src = src + suffix
                if os.path.exists(side_src):
                    try:
                        shutil.copy2(side_src, dst + suffix)
                    except Exception:
                        pass

            con = sqlite3.connect(dst)
            try:
                query = """
                    SELECT n.Id, h.PrimaryId, n.Payload, n.ArrivalTime
                    FROM Notification n
                    LEFT JOIN NotificationHandler h ON n.HandlerId = h.RecordId
                    WHERE n.Type = 'toast'
                    ORDER BY n.ArrivalTime DESC
                    LIMIT 25
                """
                rows = con.execute(query).fetchall()
            finally:
                con.close()
    except Exception:
        print("[]")
        return

    out = []
    for nid, app_id, payload, arrival in rows:
        if not payload:
            continue
        try:
            texts = extract_toast_texts(payload)
            if not texts:
                continue
            raw_app_id = str(app_id or "Windows")
            app_name = prettify_app_name(raw_app_id)
            ts_ms = int((arrival - 116444736000000000) / 10000) if arrival and arrival > 116444736000000000 else 0
            out.append({
                "id": f"win_{nid}",
                "app": app_name,
                "appId": raw_app_id,
                "title": texts[0],
                "body": " · ".join(texts[1:3]) if len(texts) > 1 else "",
                "timestamp": ts_ms,
                "source": "windows"
            })
        except Exception:
            continue

    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    main()
