import json
import os
import shutil
import sqlite3
import tempfile


def candidate_paths():
    appdata = os.environ.get("APPDATA", "")
    local = os.environ.get("LOCALAPPDATA", "")
    raw = [
        os.path.join(appdata, r"Opera Software\Opera GX Stable\Default\History"),
        os.path.join(appdata, r"Opera Software\Opera GX Stable\History"),
        os.path.join(appdata, r"Opera Software\Opera Stable\Default\History"),
        os.path.join(appdata, r"Opera Software\Opera Stable\History"),
        os.path.join(local, r"Google\Chrome\User Data\Default\History"),
        os.path.join(local, r"Microsoft\Edge\User Data\Default\History"),
        os.path.join(local, r"BraveSoftware\Brave-Browser\User Data\Default\History"),
    ]
    existing = [p for p in raw if p and os.path.exists(p)]
    existing.sort(key=lambda p: os.path.getmtime(p), reverse=True)
    return existing


def main():
    dst = os.path.join(tempfile.gettempdir(), "kirby_dl_hist_copy.db")
    out = []
    for src in candidate_paths()[:3]:
        try:
            shutil.copy2(src, dst)
            con = sqlite3.connect(dst)
            rows = con.execute(
                """
                SELECT current_path, target_path, received_bytes, total_bytes
                FROM downloads
                WHERE state = 0
                ORDER BY start_time DESC
                LIMIT 3
                """
            ).fetchall()
            con.close()
            for cur_path, tgt_path, rec, tot in rows:
                name = os.path.basename(tgt_path or cur_path or "")
                rec_b = int(rec or 0)
                tot_b = int(tot or 0)
                pct = int(round((rec_b / tot_b) * 100)) if tot_b > 0 else -1
                if pct > 99:
                    pct = 99
                out.append({
                    "name": name,
                    "currentName": os.path.basename(cur_path or ""),
                    "receivedBytes": rec_b,
                    "totalBytes": tot_b,
                    "percent": pct,
                })
            if out:
                break
        except Exception:
            continue
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    main()
