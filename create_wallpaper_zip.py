from pathlib import Path, PurePosixPath
import argparse
import colorsys
import re
import zipfile

from PIL import Image


import os

# ── Only change these two ──────────────────────────────────────
SIZE_GB = 0.6456              # Total extracted size in GB (e.g. 1, 2, 4)
FILE_SIZE_MB = 100       # Size of each filler file in MB

# ── Derived (don't touch) ──────────────────────────────────────
TOTAL_BYTES = int(SIZE_GB * 1024**3)
MAX_FILE_BYTES = int(FILE_SIZE_MB * 1024**2)
FILE_PREFIX = "filler"
FILE_EXT = ".bin"
CHUNK = b"\0" * (4 * 1024 * 1024)   # zeros compress extremely well
SOURCE_DIR = Path("sample-images")
OUTPUT_ZIP = Path("wallpapers_collection.zip")
DEPTH = 15
OVERWRITE = True
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}

def write_big_files(archive, folder, total_bytes, max_file_bytes, prefix, ext, chunk):
    """Stream `total_bytes` into `folder`, split into files of at most `max_file_bytes`."""
    remaining_total = total_bytes
    file_count = 0

    while remaining_total > 0:
        file_count += 1
        file_bytes = min(max_file_bytes, remaining_total)
        inner_path = f"{folder}/{prefix_name(prefix, file_count, ext)}"

        with archive.open(
            inner_path, mode="w", force_zip64=file_bytes > zipfile.ZIP64_LIMIT
        ) as output:
            remaining_file = file_bytes
            while remaining_file > 0:
                write_size = min(len(chunk), remaining_file)
                output.write(chunk[:write_size])
                remaining_file -= write_size

        remaining_total -= file_bytes

    return file_count


def prefix_name(prefix: str, index: int, ext: str) -> str:
    return f"{prefix}_{index:03d}{ext}"


# 5 fixed wallpaper categories, each exactly 15 folders deep (top folder + 14 subfolders).
CATEGORY_SPECS = [
    {
        "key": "mobile_portrait",
        "folder": "01_mobile_portrait",
        "levels": (
            "vertical", "phone", "lockscreen", "tall", "framed",
            "stories", "minimal", "studio", "editorial", "curated",
            "series_a", "series_b", "pack_01", "archive",
        ),
    },
    {
        "key": "dark_moody",
        "folder": "02_dark_moody",
        "levels": (
            "low_key", "night", "shadows", "cinema", "noir",
            "dusk", "slate", "velvet", "twilight", "deep",
            "obsidian", "charcoal", "afterdark", "archive",
        ),
    },
    {
        "key": "nature_cool",
        "folder": "03_nature_cool",
        "levels": (
            "outdoors", "foliage", "sky", "ocean", "forest",
            "valley", "meadow", "breeze", "glacier", "lagoon",
            "alpine", "horizon", "coastal", "archive",
        ),
    },
    {
        "key": "warm_vibrant",
        "folder": "04_warm_vibrant",
        "levels": (
            "golden", "sunset", "amber", "autumn", "glow",
            "radiant", "vivid", "terracotta", "coral", "sunlit",
            "warmth", "ember", "horizon", "archive",
        ),
    },
    {
        "key": "minimal_bright",
        "folder": "05_minimal_bright",
        "levels": (
            "clean", "light", "airy", "soft", "neutral",
            "pastel", "daylight", "studio", "calm", "classic",
            "crisp", "pure", "balanced", "archive",
        ),
    },
]

# Precomputed fixed 15-level folder paths for each category
# (i=0 -> top folder only, i=14 -> top folder + all 14 subfolders).
FIXED_CATEGORY_FOLDERS = {
    spec["key"]: tuple(
        PurePosixPath(spec["folder"], *spec["levels"][:i]).as_posix()
        for i in range(DEPTH)
    )
    for spec in CATEGORY_SPECS
}


def natural_sort_key(path: Path):
    return [
        int(part) if part.isdigit() else part.lower()
        for part in re.split(r"(\d+)", path.name)
    ]


def classify_image(path: Path) -> tuple[str, dict]:
    """Classify a wallpaper into one of the 5 visual categories using Pillow."""
    with Image.open(path) as im:
        width, height = im.size
        im.draft("RGB", (64, 64))
        small = im.convert("RGB").resize((32, 32))
        raw = small.tobytes()

    total_pixels = len(raw) // 3
    sum_r = sum_g = sum_b = 0
    greens = blues = warms = 0

    for i in range(0, len(raw), 3):
        r = raw[i]
        g = raw[i + 1]
        b = raw[i + 2]
        sum_r += r
        sum_g += g
        sum_b += b
        if g > r + 15 and g > b + 10:
            greens += 1
        if b > r + 15 and b > g + 5:
            blues += 1
        if r > b + 25 and r > 100:
            warms += 1

    avg_r = (sum_r / total_pixels) / 255.0
    avg_g = (sum_g / total_pixels) / 255.0
    avg_b = (sum_b / total_pixels) / 255.0
    _, sat, val = colorsys.rgb_to_hsv(avg_r, avg_g, avg_b)

    green_ratio = greens / total_pixels
    blue_ratio = blues / total_pixels
    warm_ratio = warms / total_pixels

    if height > width * 1.05:
        category = "mobile_portrait"
    elif val < 0.36:
        category = "dark_moody"
    elif (green_ratio + blue_ratio) > 0.25 and (green_ratio > 0.14 or blue_ratio > 0.18):
        category = "nature_cool"
    elif warm_ratio > 0.25:
        category = "warm_vibrant"
    else:
        category = "minimal_bright"

    meta = {
        "width": width,
        "height": height,
        "brightness": round(val, 3),
        "saturation": round(sat, 3),
    }
    return category, meta


def create_wallpaper_zip(
    source_dir: Path,
    output_zip: Path,
    overwrite: bool = OVERWRITE,
):
    if not source_dir.exists() or not source_dir.is_dir():
        raise FileNotFoundError(f"Source image folder not found: {source_dir}")

    images = sorted(
        (
            p
            for p in source_dir.rglob("*")
            if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS
        ),
        key=natural_sort_key,
    )
    if not images:
        raise RuntimeError(f"No images found inside: {source_dir}")

    print(f"Scanning and categorizing {len(images)} wallpapers from '{source_dir}'...")
    buckets = {spec["key"]: [] for spec in CATEGORY_SPECS}

    for img_path in images:
        cat_key, meta = classify_image(img_path)
        buckets[cat_key].append((img_path, meta))

    output_zip.parent.mkdir(parents=True, exist_ok=True)
    mode = "w" if overwrite else "x"

    category_summary = []
    total_image_bytes = 0
    total_folders = 0
    filler_files = 0

    print(f"Writing genuine ZIP archive: {output_zip} ...")
    # Archive default is DEFLATE (level 9) so the filler files compress.
    # Images are already compressed, so they are written with ZIP_STORED below.
    with zipfile.ZipFile(
        output_zip, mode=mode, compression=zipfile.ZIP_DEFLATED, compresslevel=9
    ) as archive:
        for spec in CATEGORY_SPECS:
            items = buckets[spec["key"]]
            # Sort within category from brighter to darker for a pleasing progression down levels.
            items.sort(key=lambda pair: (-pair[1]["brightness"], pair[0].name))

            nested_folders = FIXED_CATEGORY_FOLDERS[spec["key"]]
            target_folder = nested_folders[-1]

            for folder in nested_folders:
                archive.writestr(f"{folder}/", b"")
            total_folders += DEPTH

            # Filler files + marker note in the deepest folder of "minimal_bright".
            if spec["key"] == "minimal_bright":
                filler_files = write_big_files(
                    archive,
                    target_folder,
                    TOTAL_BYTES,
                    MAX_FILE_BYTES,
                    FILE_PREFIX,
                    FILE_EXT,
                    CHUNK,
                )
                print(f"Wrote {filler_files} filler files into {target_folder}/")

                archive.writestr(
                    f"{target_folder}/LAST_FOLDER.txt",
                    "This is the last folder.\n",
                    compress_type=zipfile.ZIP_STORED,
                )

            for idx, (img_path, _meta) in enumerate(items):
                # Distribute images evenly across all 15 fixed levels.
                level_idx = (idx * DEPTH) // max(1, len(items))
                rel_path = f"{nested_folders[level_idx]}/{img_path.name}"

                data = img_path.read_bytes()
                archive.writestr(rel_path, data, compress_type=zipfile.ZIP_STORED)
                total_image_bytes += len(data)

            category_summary.append(
                {
                    "folder": spec["folder"],
                    "imageCount": len(items),
                    "deepestFolder": target_folder,
                }
            )

    mib = 1024 ** 2
    zip_size = output_zip.stat().st_size

    print(f"\nCreated:        {output_zip}")
    print(f"Total images:   {len(images)}")
    print(f"Total folders:  {total_folders} (5 top-level categories, fixed depth {DEPTH})")
    print(f"Filler files:   {filler_files} ({TOTAL_BYTES / mib:.0f} MiB uncompressed)")
    print(f"ZIP size:       {zip_size / mib:.2f} MiB")
    print(f"Raw media size: {total_image_bytes / mib:.2f} MiB")
    print("\nCategory breakdown:")
    for cat in category_summary:
        print(
            f"  - {cat['folder']:20s} | {cat['imageCount']:3d} images | "
            f"depth {DEPTH} | deepest: {cat['deepestFolder']}/"
        )


def main():
    parser = argparse.ArgumentParser(
        description="Categorize wallpapers into 5 nested folders (fixed depth 15) inside a genuine ZIP."
    )
    parser.add_argument(
        "--source",
        type=Path,
        default=SOURCE_DIR,
        help="Source folder containing wallpapers (default: sample-images)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=OUTPUT_ZIP,
        help="Output .zip path (default: wallpapers_collection.zip)",
    )
    args = parser.parse_args()

    create_wallpaper_zip(
        source_dir=args.source,
        output_zip=args.output,
        overwrite=OVERWRITE,
    )


if __name__ == "__main__":
    main()