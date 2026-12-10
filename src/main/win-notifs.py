import json
import os
import shutil
import sqlite3
import tempfile
import xml.etree.ElementTree as ET


def main():
    src = os.path.expandvars(r"%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db")
    if not os.path.exists(src):
        print("[]")
        return

    dst = os.path.join(tempfile.gettempdir(), "kirby_wpn_copy.db")
    try:
        shutil.copy2(src, dst)
        con = sqlite3.connect(dst)
        query = """
            SELECT n.Id, h.PrimaryId, n.Payload, n.ArrivalTime
            FROM Notification n
            LEFT JOIN NotificationHandler h ON n.HandlerId = h.RecordId
            WHERE n.Type = 'toast'
            ORDER BY n.ArrivalTime DESC
            LIMIT 15
        """
        rows = con.execute(query).fetchall()
        con.close()
    except Exception:
        print("[]")
        return

    out = []
    for nid, app_id, payload, arrival in rows:
        if not payload:
            continue
        try:
            xml_str = payload.decode("utf-8", errors="ignore") if isinstance(payload, bytes) else str(payload)
            root = ET.fromstring(xml_str)
            texts = [el.text.strip() for el in root.iter("text") if el.text and el.text.strip()]
            if not texts:
                continue
            app_name = (app_id or "Windows").split("!")[-1].split("\\")[-1]
            # Convert Windows FILETIME (100ns since 1601) to Unix ms if valid
            ts_ms = int((arrival - 116444736000000000) / 10000) if arrival and arrival > 116444736000000000 else 0
            out.append({
                "id": f"win_{nid}",
                "app": app_name,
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
