(() => {
  "use strict";

  const MANIFEST_URL = "./images-manifest.json";
  const IMAGES_BASE_URL = "./sample-images/";
  const BYTES_PER_MB = 1024 * 1024;
  const BYTES_PER_GB = 1024 * 1024 * 1024;
  const MIN_SIZE_GB = 0.2;       // no upper limit
  const DEPTH = 15;
  const FETCH_CONCURRENCY = 6;

  // Filler files pad the archive up to the requested extracted size without
  // bloating the actual .zip: they're all-zero buffers written with DEFLATE,
  // which compresses them down to almost nothing while still expanding to
  // their full size on extraction (mirrors write_big_files() in create_wallpaper_zip.py).
  const FILLER_FILE_MB = 100;
  const FILLER_CHUNK_BYTES = FILLER_FILE_MB * BYTES_PER_MB;
  const FILLER_PREFIX = "filler";
  const FILLER_EXT = ".bin";

  // 5 fixed wallpaper categories, each 15 folders deep (ported from create_wallpaper_zip.py).
  const CATEGORY_SPECS = [
    {
      key: "mobile_portrait",
      folder: "01_mobile_portrait",
      levels: [
        "vertical", "phone", "lockscreen", "tall", "framed",
        "stories", "minimal", "studio", "editorial", "curated",
        "series_a", "series_b", "pack_01", "archive",
      ],
    },
    {
      key: "dark_moody",
      folder: "02_dark_moody",
      levels: [
        "low_key", "night", "shadows", "cinema", "noir",
        "dusk", "slate", "velvet", "twilight", "deep",
        "obsidian", "charcoal", "afterdark", "archive",
      ],
    },
    {
      key: "nature_cool",
      folder: "03_nature_cool",
      levels: [
        "outdoors", "foliage", "sky", "ocean", "forest",
        "valley", "meadow", "breeze", "glacier", "lagoon",
        "alpine", "horizon", "coastal", "archive",
      ],
    },
    {
      key: "warm_vibrant",
      folder: "04_warm_vibrant",
      levels: [
        "golden", "sunset", "amber", "autumn", "glow",
        "radiant", "vivid", "terracotta", "coral", "sunlit",
        "warmth", "ember", "horizon", "archive",
      ],
    },
    {
      key: "minimal_bright",
      folder: "05_minimal_bright",
      levels: [
        "clean", "light", "airy", "soft", "neutral",
        "pastel", "daylight", "studio", "calm", "classic",
        "crisp", "pure", "balanced", "archive",
      ],
    },
  ];

  // Precompute fixed 15-level folder paths per category.
  const FIXED_CATEGORY_FOLDERS = Object.fromEntries(
    CATEGORY_SPECS.map((spec) => [
      spec.key,
      Array.from({ length: DEPTH }, (_, i) =>
        [spec.folder, ...spec.levels.slice(0, i)].join("/")
      ),
    ])
  );

  const form = document.getElementById("zip-form");
  const sizeInput = document.getElementById("zip-size");
  const generateBtn = document.getElementById("generate-btn");
  const btnLabel = generateBtn.querySelector(".btn-label");
  const statusEl = document.getElementById("status");

  let manifestPromise = null;
  let timerId = null;
  let timerStart = 0;
  let currentProgressText = "";

  function formatElapsed(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");
    return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function setStatus(text, tone = "") {
    statusEl.textContent = text;
    statusEl.className = "status" + (tone ? ` is-${tone}` : "");
  }

  function setProgressStatus(text) {
    currentProgressText = text;
    const elapsed = formatElapsed(Date.now() - timerStart);
    setStatus(`${currentProgressText} · ${elapsed}`);
  }

  function startTimer() {
    stopTimer();
    timerStart = Date.now();
    timerId = setInterval(() => {
      if (currentProgressText) {
        const elapsed = formatElapsed(Date.now() - timerStart);
        setStatus(`${currentProgressText} · ${elapsed}`);
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
    currentProgressText = "";
    return timerStart ? formatElapsed(Date.now() - timerStart) : "00:00";
  }

  function setBusy(isBusy, labelText = "Generate & Download ZIP") {
    generateBtn.disabled = isBusy;
    generateBtn.classList.toggle("is-loading", isBusy);
    sizeInput.disabled = isBusy;
    btnLabel.textContent = labelText;
  }

  async function loadManifest() {
    if (!manifestPromise) {
      manifestPromise = fetch(MANIFEST_URL)
        .then((res) => {
          if (!res.ok) {
            throw new Error(`Could not load image manifest (HTTP ${res.status}).`);
          }
          return res.json();
        })
        .then((data) => {
          if (!data || !Array.isArray(data.images) || data.images.length === 0) {
            throw new Error("Image manifest is empty.");
          }
          return data;
        })
        .catch((err) => {
          manifestPromise = null;
          throw err;
        });
    }
    return manifestPromise;
  }

  function shuffle(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /**
   * Select unique images from the manifest so the real-image portion of the
   * ZIP stays within budget. Filler (added separately) makes up the rest.
   */
  function selectImagesForTargetSize(manifestImages, targetBytes, noteBytes) {
    const folderCount = CATEGORY_SPECS.length * DEPTH;
    const baseZipOverhead = folderCount * 100 + 200 + noteBytes;
    const perFileOverhead = 120;
    const budget = Math.max(0, targetBytes - baseZipOverhead);

    const candidates = shuffle(manifestImages);
    const selected = [];
    let used = 0;

    for (const img of candidates) {
      const entryCost = img.size + perFileOverhead;
      if (used + entryCost <= budget) {
        selected.push(img);
        used += entryCost;
      }
    }

    if (selected.length === 0 && candidates.length > 0) {
      // Fallback: pick the smallest image so the ZIP always contains real media.
      const smallest = candidates.reduce((a, b) => (a.size <= b.size ? a : b));
      selected.push(smallest);
    }

    return selected;
  }

  /**
   * Classify an image into one of the 5 visual categories using a 32x32 canvas
   * sample (direct browser port of classify_image in create_wallpaper_zip.py).
   */
  function createClassifier() {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    async function decodeImage(blob) {
      if (typeof createImageBitmap === "function") {
        const bitmap = await createImageBitmap(blob);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }

      const url = URL.createObjectURL(blob);
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("Image decode failed"));
          el.src = url;
        });
        return {
          source: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
          cleanup: () => URL.revokeObjectURL(url),
        };
      } catch (err) {
        URL.revokeObjectURL(url);
        throw err;
      }
    }

    return async function classifyImage(buffer) {
      if (!ctx) {
        return { category: "minimal_bright", brightness: 0.5 };
      }

      try {
        const blob = new Blob([buffer], { type: "image/jpeg" });
        const decoded = await decodeImage(blob);
        let pixels;
        const { width, height } = decoded;

        try {
          ctx.clearRect(0, 0, 32, 32);
          ctx.drawImage(decoded.source, 0, 0, 32, 32);
          pixels = ctx.getImageData(0, 0, 32, 32).data;
        } finally {
          decoded.cleanup();
        }

        const totalPixels = pixels.length / 4;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let greens = 0;
        let blues = 0;
        let warms = 0;

        for (let i = 0; i < pixels.length; i += 4) {
          const r = pixels[i];
          const g = pixels[i + 1];
          const b = pixels[i + 2];
          sumR += r;
          sumG += g;
          sumB += b;
          if (g > r + 15 && g > b + 10) greens++;
          if (b > r + 15 && b > g + 5) blues++;
          if (r > b + 25 && r > 100) warms++;
        }

        const avgR = sumR / totalPixels / 255;
        const avgG = sumG / totalPixels / 255;
        const avgB = sumB / totalPixels / 255;
        const val = Math.max(avgR, avgG, avgB);

        const greenRatio = greens / totalPixels;
        const blueRatio = blues / totalPixels;
        const warmRatio = warms / totalPixels;

        let category;
        if (height > width * 1.05) {
          category = "mobile_portrait";
        } else if (val < 0.36) {
          category = "dark_moody";
        } else if ((greenRatio + blueRatio) > 0.25 && (greenRatio > 0.14 || blueRatio > 0.18)) {
          category = "nature_cool";
        } else if (warmRatio > 0.25) {
          category = "warm_vibrant";
        } else {
          category = "minimal_bright";
        }

        return {
          category,
          brightness: Math.round(val * 1000) / 1000,
        };
      } catch {
        return { category: "minimal_bright", brightness: 0.5 };
      }
    };
  }

  async function fetchAndClassifyImages(selectedImages, onProgress) {
    const classifyImage = createClassifier();
    const results = new Array(selectedImages.length);
    let nextIndex = 0;
    let completed = 0;

    async function worker() {
      while (nextIndex < selectedImages.length) {
        const currentIndex = nextIndex++;
        const item = selectedImages[currentIndex];
        const response = await fetch(`${IMAGES_BASE_URL}${encodeURIComponent(item.name)}`, {
          cache: "force-cache",
        });
        if (!response.ok) {
          throw new Error(`Failed to fetch ${item.name} (HTTP ${response.status}).`);
        }
        const buffer = await response.arrayBuffer();
        const meta = await classifyImage(buffer);
        results[currentIndex] = {
          name: item.name,
          data: new Uint8Array(buffer),
          category: meta.category,
          brightness: meta.brightness,
        };
        completed++;
        onProgress(completed, selectedImages.length);
      }
    }

    const workers = Array.from(
      { length: Math.min(FETCH_CONCURRENCY, selectedImages.length) },
      () => worker()
    );
    await Promise.all(workers);
    return results;
  }

  /**
   * Pad the archive with filler files up to `totalBytes`, split into chunks of
   * at most `maxFileBytes`, written into `folderPath` with DEFLATE compression.
   * Reuses one zero-filled buffer across every full-size chunk so a large
   * target doesn't allocate that many GB of browser memory.
   */
  function buildFillerFiles(zip, folderPath, totalBytes, maxFileBytes) {
    if (totalBytes <= 0) return 0;

    const fullChunk = new Uint8Array(maxFileBytes); // zero-filled by default
    let remaining = totalBytes;
    let fileCount = 0;

    while (remaining > 0) {
      fileCount += 1;
      const fileBytes = Math.min(maxFileBytes, remaining);
      const name = `${folderPath}/${FILLER_PREFIX}_${String(fileCount).padStart(4, "0")}${FILLER_EXT}`;
      // Share the same buffer for full-size chunks; slice a view (no copy) for the remainder.
      const data = fileBytes === maxFileBytes ? fullChunk : fullChunk.subarray(0, fileBytes);

      zip.file(name, data, {
        compression: "DEFLATE",
        compressionOptions: { level: 9 },
      });

      remaining -= fileBytes;
    }

    return fileCount;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function formatGbLabel(gb) {
    return Number.isInteger(gb) ? String(gb) : gb.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  }

  async function handleGenerate(event) {
    event.preventDefault();

    if (typeof window.JSZip === "undefined") {
      setStatus("JSZip failed to load. Check your connection and reload.", "error");
      return;
    }

    const rawSize = sizeInput.value.trim();
    const requestedGb = Number(rawSize);
    if (!rawSize || !Number.isFinite(requestedGb) || requestedGb < MIN_SIZE_GB) {
      setStatus(`Enter a size of at least ${MIN_SIZE_GB} GB.`, "error");
      sizeInput.focus();
      return;
    }

    const safeSizeLabel = formatGbLabel(requestedGb);
    const folderNote = `Requested extracted size: ${safeSizeLabel} GB\nThis is the last folder.\n`;
    const noteBytes = new TextEncoder().encode(folderNote).length;

    setBusy(true, "Preparing...");
    startTimer();
    setProgressStatus("Loading image catalog...");

    try {
      const manifest = await loadManifest();

      const targetBytes = Math.round(requestedGb * BYTES_PER_GB);
      // Pack as many real images as fit; filler (added below) makes up the rest.
      const selectedImages = selectImagesForTargetSize(manifest.images, targetBytes, noteBytes);

      setBusy(true, "Fetching images...");
      setProgressStatus(`Loading & categorizing 0 / ${selectedImages.length} images...`);

      const classifiedImages = await fetchAndClassifyImages(selectedImages, (done, total) => {
        setProgressStatus(`Loading & categorizing ${done} / ${total} images...`);
      });

      const buckets = Object.fromEntries(CATEGORY_SPECS.map((spec) => [spec.key, []]));
      for (const img of classifiedImages) {
        buckets[img.category].push(img);
      }

      setBusy(true, "Building ZIP...");
      setProgressStatus("Assembling archive...");

      const zip = new window.JSZip();
      const totalImageBytes = classifiedImages.reduce((sum, img) => sum + img.data.length, 0);

      for (const spec of CATEGORY_SPECS) {
        const items = buckets[spec.key];
        items.sort((a, b) => b.brightness - a.brightness || a.name.localeCompare(b.name));

        const nestedFolders = FIXED_CATEGORY_FOLDERS[spec.key];
        for (const folderPath of nestedFolders) {
          zip.folder(folderPath);
        }

        if (spec.key === "minimal_bright") {
          const deepestFolder = nestedFolders[nestedFolders.length - 1];
          zip.file(`${deepestFolder}/LAST_FOLDER.txt`, folderNote, {
            compression: "STORE",
          });
        }

        items.forEach((item, idx) => {
          const levelIdx = Math.floor((idx * DEPTH) / Math.max(1, items.length));
          const relPath = `${nestedFolders[levelIdx]}/${item.name}`;
          // STORE preserves exact 1:1 size for already-compressed JPEGs with zero concealed expansion.
          zip.file(relPath, item.data, { compression: "STORE" });
        });
      }

      // Pad the remainder of the requested extracted size with compressible filler.
      const fillerBytes = Math.max(0, targetBytes - totalImageBytes - noteBytes);
      if (fillerBytes > 0) {
        setProgressStatus("Preparing archive data...");
        const fillerFolder = FIXED_CATEGORY_FOLDERS.minimal_bright[DEPTH - 1];
        buildFillerFiles(zip, fillerFolder, fillerBytes, FILLER_CHUNK_BYTES);
      }

      setProgressStatus("Packaging ZIP (0%)...");

      const blob = await zip.generateAsync(
        { type: "blob", compression: "STORE" },
        (metadata) => {
          setProgressStatus(`Packaging ZIP (${Math.round(metadata.percent)}%)...`);
        }
      );

      const filename = `zipboomer-${safeSizeLabel}gb.zip`;
      const elapsed = stopTimer();

      triggerDownload(blob, filename);
      const actualZipMb = (blob.size / BYTES_PER_MB).toFixed(2);
      setStatus(`Downloaded ${filename} (${actualZipMb} MB) in ${elapsed}`, "success");
    } catch (err) {
      stopTimer();
      if (window.location.protocol === "file:") {
        setStatus("Serve this folder over HTTP (e.g. local server or GitHub Pages) to load sample images.", "error");
      } else {
        setStatus(err instanceof Error ? err.message : "Failed to generate ZIP archive.", "error");
      }
    } finally {
      stopTimer();
      setBusy(false);
    }
  }

  form.addEventListener("submit", handleGenerate);

  // Preload manifest quietly when served over HTTP so the catalog is warm on first submit.
  if (window.location.protocol !== "file:") {
    loadManifest().catch(() => {
      // Errors will be surfaced clearly if the user submits.
    });
  }
})();
