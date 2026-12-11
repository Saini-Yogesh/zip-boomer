# ZipBoomer

A minimal, frontend-only web application that builds genuine wallpaper ZIP archives directly in the browser using HTML, CSS, vanilla JavaScript, and [JSZip](https://stuk.github.io/jszip/).

## Features

- Runs completely client-side in the browser with no backend.
- Organizes real images from `sample-images/` into 5 visual categories across 15 nested folder levels (ported from `create_wallpaper_zip.py`).
- Includes your custom secret message as `secret_message.txt` inside the deepest folder (`05_minimal_bright/.../archive/secret_message.txt`).
- Bounded archive sizes (1–100 MB, capped to available images) using uncompressed `STORE` entries so archives stay 1:1 with no concealed oversized payloads.

## Project Structure

- `index.html`, `styles.css`, `app.js` — ZipBoomer web app
- `images-manifest.json` — static index of filenames and byte sizes in `sample-images/`
- `sample-images/` — source wallpaper images
- `create_wallpaper_zip.py` — preserved original Python CLI script
- `.nojekyll` — disables Jekyll processing for fast static serving on GitHub Pages

## Run Locally

Because browsers restrict `fetch()` on `file://` URLs, serve the folder over local HTTP:

```bash
npx serve .
```

Or with Python:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` (or the port printed by `serve`).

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
