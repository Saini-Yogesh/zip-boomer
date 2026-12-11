# ZipBoomer

A minimal, frontend-only web application that builds genuine wallpaper ZIP archives directly in the browser using HTML, CSS, vanilla JavaScript, and [JSZip](https://stuk.github.io/jszip/).

## Features

- Runs completely client-side in the browser with no backend.
- Minimal single-input UI: choose a target ZIP size (1–100 MB) and download immediately.
- Organizes real images from `sample-images/` into 5 visual categories across 15 nested folder levels.
- Writes `LAST_FOLDER.txt` with the requested archive size inside `05_minimal_bright/.../archive/LAST_FOLDER.txt`.
- Bounded archive sizes using uncompressed `STORE` entries so archives stay 1:1 with no concealed oversized payloads.

## Project Structure

- `index.html`, `styles.css`, `app.js` — ZipBoomer web app
- `images-manifest.json` — static index of filenames and byte sizes in `sample-images/`
- `sample-images/` — source wallpaper images
- `run_zipboomer.bat` — one-click local launcher for Windows
- `create_wallpaper_zip.py` & `requirements.txt` — preserved Python CLI script and isolated `.venv` dependency
- `.github/workflows/deploy-pages.yml` & `.nojekyll` — automated GitHub Pages deployment

## Run Locally

Because browsers restrict `fetch()` on `file://` URLs, serve the folder over local HTTP:

- **Windows:** double-click `run_zipboomer.bat` (or run `.\run_zipboomer.bat`).
- **Cross-platform:**
  ```bash
  python -m http.server 8000
  ```
  Then open `http://127.0.0.1:8000`.

## Deploy to GitHub Pages (GitHub Actions)

This repo includes `.github/workflows/deploy-pages.yml`, which deploys directly from `main` without needing a separate `gh-pages` branch.

1. Push the project to GitHub on the `main` branch:
   ```bash
   git init
   git add .
   git commit -m "Add ZipBoomer frontend web app"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<your-repo>.git
   git push -u origin main
   ```
2. On GitHub, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **GitHub Actions**.
4. Every push to `main` (or manual run from the **Actions** tab) will automatically deploy ZipBoomer to `https://<your-username>.github.io/<your-repo>/`.
