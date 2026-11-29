"""Load football_data.zip into Supabase.

Run on YOUR computer, never in the browser. It needs the SERVICE ROLE key, which bypasses row-level security.
Usage (PowerShell):
  $env:SUPABASE_URL="https://YOUR-PROJECT-REF.supabase.co"
  $env:SUPABASE_SERVICE_KEY="your-service-role-key"
  python scripts/seed_players.py path\\to\\football_data.zip
"""
import json, os, sys, zipfile, requests

URL = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_KEY"]
HEADERS = {"apikey": KEY, "Authorization": f"Bearer {KEY}",
           "Content-Type": "application/json", "Prefer": "resolution=merge-duplicates,return=minimal"}
BATCH = 500

def post(table, rows):
    for i in range(0, len(rows), BATCH):
        r = requests.post(f"{URL}/rest/v1/{table}", headers=HEADERS, json=rows[i:i+BATCH], timeout=60)
        if r.status_code >= 300:
            sys.exit(f"{table} batch {i}: HTTP {r.status_code} {r.text[:300]}")
    print(f"{table}: {len(rows)} rows")

def main(zip_path):
    z = zipfile.ZipFile(zip_path)
    clubs_json = json.loads(z.read("clubs.json"))
    players_json = json.loads(z.read("players.json"))

    # Squad size per club, counted from players.json (clubs.json has no squad_size field).
    squad_size = {}
    for club in players_json["clubs"]:
        squad_size[club["club_id"]] = len(club["players"])

    clubs, club_ids = [], set()
    for league in clubs_json["leagues"]:
        for c in league["clubs"]:
            club_ids.add(c["club_id"])
            clubs.append({"club_id": c["club_id"], "club_name": c["club_name"],
                          "league": league.get("league_name"), "country": c.get("club_country"),
                          "squad_size": squad_size.get(c["club_id"], 0)})
    post("clubs", clubs)

    players = {}
    for club in players_json["clubs"]:
        for p in club["players"]:
            players[p["player_id"]] = {
                "player_id": p["player_id"], "name": p["name"], "short_name": p.get("short_name"),
                "nationality": p.get("nationality"), "dob": p.get("dob"),
                "positions": p.get("positions") or [], "club_id": club.get("club_id"),
                "loaned_from_text": p.get("loaned_from"), "is_loaned": bool(p.get("loaned_from"))}
    for group in players_json["unattached"]:
        for p in group["players"]:
            players[p["player_id"]] = {
                "player_id": p["player_id"], "name": p["name"], "short_name": p.get("short_name"),
                "nationality": group.get("nation"), "dob": p.get("dob"),
                "positions": p.get("positions") or [], "club_id": None,
                "loaned_from_text": None, "is_loaned": False}
    rows = list(players.values())
    bad = [r for r in rows if r["club_id"] is not None and r["club_id"] not in club_ids]
    if bad:
        sys.exit(f"{len(bad)} players point at a club_id not in clubs.json; stop and report")
    post("players", rows)

if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: seed_players.py football_data.zip")
    main(sys.argv[1])
