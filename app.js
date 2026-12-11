(() => {
  "use strict";

  const MANIFEST_URL = "./images-manifest.json";
  const IMAGES_BASE_URL = "./sample-images/";
  const BYTES_PER_MB = 1024 * 1024;
  const MIN_SIZE_MB = 1;
  const MAX_SIZE_MB = 100;
  const MAX_MESSAGE_LENGTH = 2000;
  const DEPTH = 15;
  const FETCH_CONCURRENCY = 6;
  const DEFAULT_SECRET_MESSAGE = "This is the last folder.\n";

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
  const messageInput = document.getElementById("secret-message");
  const generateBtn = document.getElementById("generate-btn");
  const btnLabel = generateBtn.querySelector(".btn-label");
  const statusEl = document.getElementById("status");
  const sizeHintEl = document.getElementById("size-hint");

  let manifestPromise = null;
  let maxAllowedMb = MAX_SIZE_MB;

  function setStatus(text, tone = "") {
    statusEl.textContent = text;
    statusEl.className = "status" + (tone ? ` is-${tone}` : "");
  }

  function setBusy(isBusy, labelText = "Generate & Download ZIP") {
    generateBtn.disabled = isBusy;
    generateBtn.classList.toggle("is-loading", isBusy);
    sizeInput.disabled = isBusy;
    messageInput.disabled = isBusy;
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
          const availableMb = Math.floor(data.totalBytes / BYTES_PER_MB);
          maxAllowedMb = Math.max(MIN_SIZE_MB, Math.min(MAX_SIZE_MB, availableMb));
          sizeInput.max = String(maxAllowedMb);
          sizeHintEl.textContent = `Allowed range: ${MIN_SIZE_MB}–${maxAllowedMb} MB`;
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
   * Select unique images from the manifest so the resulting STORE ZIP matches
   * the requested size closely without exceeding the bounded target or padding.
   */
  function selectImagesForTargetSize(manifestImages, targetBytes, messageBytes) {
    const folderCount = CATEGORY_SPECS.length * DEPTH;
    const baseZipOverhead = folderCount * 100 + 200 + messageBytes;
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
        const response = await fetch(`${IMAGES_BASE_URL}${encodeURIComponent(item.name)}`);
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

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function handleGenerate(event) {
    event.preventDefault();

    if (typeof window.JSZip === "undefined") {
      setStatus("JSZip failed to load. Check your connection and reload.", "error");
      return;
    }

    const rawSize = sizeInput.value.trim();
    const requestedMb = Number(rawSize);
    if (!rawSize || !Number.isFinite(requestedMb) || requestedMb < MIN_SIZE_MB || requestedMb > maxAllowedMb) {
      setStatus(`Enter a valid ZIP size between ${MIN_SIZE_MB} and ${maxAllowedMb} MB.`, "error");
      sizeInput.focus();
      return;
    }

    const rawMessage = messageInput.value.slice(0, MAX_MESSAGE_LENGTH);
    const secretText = rawMessage.trim().length > 0
      ? (rawMessage.endsWith("\n") ? rawMessage : `${rawMessage}\n`)
      : DEFAULT_SECRET_MESSAGE;
    const messageBytes = new TextEncoder().encode(secretText).length;

    setBusy(true, "Preparing...");
    setStatus("Loading image catalog...");

    try {
      const manifest = await loadManifest();

      // Re-check against dynamically verified manifest ceiling.
      if (requestedMb > maxAllowedMb) {
        setStatus(`Maximum available archive size is ${maxAllowedMb} MB.`, "error");
        return;
      }

      const targetBytes = Math.round(requestedMb * BYTES_PER_MB);
      const selectedImages = selectImagesForTargetSize(manifest.images, targetBytes, messageBytes);

      setBusy(true, "Fetching images...");
      setStatus(`Loading & categorizing 0 / ${selectedImages.length} images...`);

      const classifiedImages = await fetchAndClassifyImages(selectedImages, (done, total) => {
        setStatus(`Loading & categorizing ${done} / ${total} images...`);
      });

      const buckets = Object.fromEntries(CATEGORY_SPECS.map((spec) => [spec.key, []]));
      for (const img of classifiedImages) {
        buckets[img.category].push(img);
      }

      setBusy(true, "Building ZIP...");
      setStatus("Assembling archive...");

      const zip = new window.JSZip();

      for (const spec of CATEGORY_SPECS) {
        const items = buckets[spec.key];
        items.sort((a, b) => b.brightness - a.brightness || a.name.localeCompare(b.name));

        const nestedFolders = FIXED_CATEGORY_FOLDERS[spec.key];
        for (const folderPath of nestedFolders) {
          zip.folder(folderPath);
        }

        if (spec.key === "minimal_bright") {
          const deepestFolder = nestedFolders[nestedFolders.length - 1];
          zip.file(`${deepestFolder}/secret_message.txt`, secretText, {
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

      const blob = await zip.generateAsync(
        { type: "blob", compression: "STORE" },
        (metadata) => {
          setStatus(`Packaging ZIP (${Math.round(metadata.percent)}%)...`);
        }
      );

      const safeSizeLabel = Number.isInteger(requestedMb)
        ? String(requestedMb)
        : requestedMb.toFixed(1).replace(/\.0$/, "");
      const filename = `zipboomer-${safeSizeLabel}mb.zip`;

      triggerDownload(blob, filename);
      const actualMb = (blob.size / BYTES_PER_MB).toFixed(2);
      setStatus(
        `Downloaded ${filename} (${actualMb} MB, ${classifiedImages.length} images).`,
        "success"
      );
    } catch (err) {
      if (window.location.protocol === "file:") {
        setStatus("Serve this folder over HTTP (e.g. local server or GitHub Pages) to load sample images.", "error");
      } else {
        setStatus(err instanceof Error ? err.message : "Failed to generate ZIP archive.", "error");
      }
    } finally {
      setBusy(false);
    }
  }

  form.addEventListener("submit", handleGenerate);

  // Preload manifest quietly when served over HTTP so bounds stay accurate.
  if (window.location.protocol !== "file:") {
    loadManifest().catch(() => {
      // Errors will be surfaced clearly if the user submits.
    });
  }
})();
