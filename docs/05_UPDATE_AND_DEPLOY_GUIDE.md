# GeoInformer AI — Update & Raspberry Pi Deployment Guide

Always use GitHub (`origin/main`) as the source of truth: **Windows -> GitHub -> Raspberry Pi**.

## 1. Standard Release Flow (Frontend UI + Python/Docs)
Because Node.js/npm is not installed on the Pi, build `frontend/dist` on Windows and copy only `dist/` to the Pi after pushing code to GitHub.

### A. Build & Verify on Windows

    Set-Location "D:\STEM\Capstone\cap g12 22307\geoInformerai\frontend"
    npm install
    npm run lint
    npx tsx --test src/utils/workstationLogic.test.ts
    npm run build

### B. Commit & Push to GitHub First

    Set-Location "D:\STEM\Capstone\cap g12 22307\geoInformerai"
    git status -s
    git add docs frontend runtime scripts supabase tests data model_release deploy
    git commit -m "Describe your change"
    git push origin main

### C. Pull & Deploy onto Raspberry Pi (`pi@pi.local`)

    ssh pi@pi.local "cd /home/pi/geopi-bench && git pull --ff-only origin main && rm -rf /home/pi/geopi-bench/frontend/dist"
    scp -r .\frontend\dist pi@pi.local:/home/pi/geopi-bench/frontend/dist
    ssh -t pi@pi.local "sudo systemctl restart geopi.service geopi-sync.service"
    curl.exe -sI http://pi.local:8000/ | Select-Object -First 6

## 2. Backend / Python / Model / Docs-Only Update
If `frontend/src/` did not change, skip the Vite build and `scp`:
1. On Windows: run `.venv-train\Scripts\pytest.exe`, commit, and `git push origin main`.
2. On Pi:

    cd /home/pi/geopi-bench
    git pull --ff-only origin main
    .venv/bin/pytest
    sudo systemctl restart geopi.service geopi-sync.service

## 3. Syncing Clean Frontend Edits from AI Studio (No Scratch Bloat)
Never extract and copy an entire AI Studio ZIP into the repo—AI Studio workspaces contain `.aistudio/`, `public/assets/aistudio/`, `bun.lock`, and `metadata.json`.
Instead, copy only the changed files under `src/` (excluding `src/assets/`), verify `git status -s`, then run `npm run lint` and `npm run build` before committing.

## 4. Supabase Schema & Secret Updates
- Schema changes: edit `supabase/migrations/`, apply SQL in the Supabase Dashboard SQL Editor, then push to GitHub.
- Pi secrets: edit `/home/pi/geopi-bench/.env` directly over SSH and run `sudo systemctl restart geopi-sync.service`. Never commit `.env` to Git.

## 5. Rollback

    git revert <bad_commit_sha>
    git push origin main

Then pull on the Pi (and re-run `npm run build` + `scp` if frontend files were reverted).