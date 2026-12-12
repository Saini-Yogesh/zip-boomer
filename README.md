# ZipBoomer

A minimal, dark-themed, frontend-only web app that builds nested wallpaper ZIP archives directly in the browser using vanilla JavaScript and [JSZip](https://stuk.github.io/jszip/) — no backend required.

**Live Demo:** https://saini-yogesh.github.io/zip-boomer/

## Highlights

- **100% Client-Side** — Runs locally in the browser or directly on GitHub Pages.
- **Precomputed Image Catalog** — `images-manifest.json` stores sizes, categories, and brightness for all 100 wallpapers in `sample-images/`, skipping client-side JPEG decoding.
- **Structured Archive Layout** — Organizes wallpapers across 5 visual categories and 10 nested folder levels (`01_mobile_portrait` through `05_minimal_bright`).
- **Live Progress & Timer** — Shows real-time fetch/packaging progress with an elapsed timer and uses `cache: "no-store"` so image data isn't kept in browser cache.

## Run Locally

Because browsers block `fetch()` over `file://`, serve the project over local HTTP:

- **Windows:** double-click `run_zipboomer.bat` (opens `http://127.0.0.1:8000` automatically).
- **Any OS:**
  ```bash
  python -m http.server 8000
  ```
  Then open `http://127.0.0.1:8000`.

## Python CLI (Optional)

The original script is preserved in `create_wallpaper_zip.py` with an isolated dependency list in `requirements.txt`:

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python create_wallpaper_zip.py
```

## Deploy to GitHub Pages

`.github/workflows/deploy-pages.yml` deploys directly from `main` without a separate `gh-pages` branch:

1. Push to `main`.
2. Go to **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. Every push to `main` automatically publishes the site.

## Structure

| Path | Purpose |
| --- | --- |
| `index.html`, `app.js` | ZipBoomer frontend app (with inlined critical CSS) |
| `images-manifest.json` | Precomputed catalog for `sample-images/` |
| `sample-images/` | 100 source wallpapers |
| `run_zipboomer.bat` | One-click Windows local server launcher |
| `create_wallpaper_zip.py`, `requirements.txt` | Preserved Python CLI script and Pillow dependency |
| `.github/workflows/deploy-pages.yml`, `.nojekyll` | GitHub Pages Actions deployment |
