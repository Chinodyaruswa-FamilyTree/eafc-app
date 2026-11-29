# Football Career Manager (web version)

Front end: `web/index.html` (the approved design, wired to the back end).
Back end: Supabase (Postgres, authentication, row-level security).
Hosting: GitHub Pages (free, static files only).

## What works in this version
- Sign in or create an account (email and password).
- See your careers, create a career from any club in the database, and delete a career (Cancel or Delete only).
- Every save is written to Supabase at once.

## What does not work yet
- Dashboard, Squad, Match entry, Line-up, Registration, Calendar, Form, Stats and the other screens still show their empty states. Their workbook rules are not ported yet.
- Settings save to Supabase, but nothing reads them back yet.
- The app needs internet. There is no offline mode in this version.

## Setup, once

1. **Create the Supabase project.** Go to supabase.com, create a project, and save the database password.
2. **Turn off email confirmation** for simple testing: Authentication > Providers > Email > turn off "Confirm email". Turn it back on before you share the app.
3. **Create the tables.** Open SQL Editor > New query. Paste the whole of `supabase/schema.sql` and run it.
4. **Copy your keys.** Project Settings > API. Copy the Project URL and the publishable (anon) key into `web/api.js`, replacing the two placeholders. Never copy the service_role key into any file in this folder.
5. **Load the players.** On your computer, with Python 3 and `requests` installed (`pip install requests`), run in PowerShell from this folder:
   ```
   $env:SUPABASE_URL="https://YOUR-PROJECT-REF.supabase.co"
   $env:SUPABASE_SERVICE_KEY="your-service-role-key"
   python scripts/seed_players.py "C:\path\to\football_data.zip"
   ```
   It should print 493 clubs and 13,825 players. Run it once. Running it again only updates the same rows.

## Test locally
Open `web/index.html` through a local server, not by double-clicking, so the module loads:
```
cd web
python -m http.server 8000
```
Then open http://localhost:8000 in a browser.

## Publish on GitHub Pages
1. Create a GitHub repository. Put the contents of the `web` folder at the top level of the repository (so `index.html` and `api.js` sit together at the root).
2. Repository Settings > Pages > Source: Deploy from a branch > main > / (root).
3. The site appears at https://YOUR-USERNAME.github.io/REPOSITORY-NAME/ after a minute.
4. In Supabase, Authentication > URL Configuration, add that address as the Site URL.

## Security notes
- The publishable key in the browser is safe only because row-level security is on for every table. Don't turn it off.
- Keep the service_role key out of GitHub. It is used only by `scripts/seed_players.py` on your computer.
- Free Supabase projects pause after a period of inactivity. Open the project dashboard to wake it.
