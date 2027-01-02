"""Prepare synthetic local image fixtures; never contacts a remote service or database."""

import argparse
import hashlib
import json
import re
import struct
from pathlib import Path
from urllib.parse import quote
import zlib


ORIGIN = "http://127.0.0.1:18084"
CDN = "https://cdn.jsdelivr.net/gh/mercurjs/mercur@main/static/"


def chunk(kind, payload):
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(
        ">I", zlib.crc32(kind + payload)
    )


def image(name, width, height):
    # Deliberately synthetic color pattern, not a product photograph. Distinct
    # stable bytes exercise decoding without pulling real media over the network.
    digest = hashlib.sha256(name.encode()).digest()
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            xx, yy = x // 4, y // 4
            noise = (xx * 17 + yy * 31 + (xx ^ yy) * 13) % 32
            rows.extend((
                (digest[0] + xx // 8 + noise) % 256,
                (digest[1] + yy // 8 + noise) % 256,
                (digest[2] + (xx + yy) // 8 + noise) % 256,
            ))
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b"")
    )


def sql(value):
    return "'" + value.replace("'", "''") + "'"


def prepare(seed_path, output):
    seed_bytes = seed_path.read_bytes()
    seed = seed_bytes.decode("utf-8")
    photos = sorted(set(re.findall(re.escape(CDN) + r"[a-z0-9-]+\.png", seed)))
    sellers = sorted(set(re.findall(r'\{ name: "([^"]+)", email: "[^"]+"', seed)))
    if not photos or not sellers:
        raise ValueError("Unexpected seed shape; inspect it before changing fixture")
    output.mkdir(parents=True, exist_ok=False)
    media = output / "media"
    media.mkdir()
    files = []
    updates = []

    def write(name, width, height):
        data = image(name, width, height)
        (media / name).write_bytes(data)
        files.append({"name": name, "width": width, "height": height,
                      "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
        return f"{ORIGIN}/{name}"

    for photo in photos:
        name = photo.rsplit("/", 1)[1]
        local = write(name, 800, 800)
        updates.extend([
            f"UPDATE product SET thumbnail = {sql(local)} WHERE thumbnail = {sql(photo)};",
            f"UPDATE image SET url = {sql(local)} WHERE url = {sql(photo)};",
        ])

    for seller in sellers:
        slug = re.sub(r"[^a-z0-9]+", "-", seller.lower()).strip("-")
        if not slug:
            raise ValueError("Invalid synthetic seller slug")
        source_logo = "https://api.dicebear.com/9.x/initials/svg?seed=" + quote(seller, safe="")
        source_banner = f"https://picsum.photos/seed/{slug}/1200/320"
        logo = write(f"seller-{slug}-logo.png", 128, 128)
        banner = write(f"seller-{slug}-banner.png", 1200, 320)
        updates.append(
            f"UPDATE seller SET logo = {sql(logo)}, banner = {sql(banner)} "
            f"WHERE name = {sql(seller)} AND logo = {sql(source_logo)} "
            f"AND banner = {sql(source_banner)};"
        )

    guard = """BEGIN;
SET LOCAL statement_timeout = '15s';
DO $guard$
BEGIN
  IF current_database() <> 'agestyles_mercur_lab' OR current_user <> 'agestyles_lab' THEN
    RAISE EXCEPTION 'This fixture is restricted to the disposable CI lab';
  END IF;
END
$guard$;
"""
    checks = f"""DO $check$
BEGIN
  IF (SELECT count(DISTINCT url) FROM image WHERE url LIKE '{ORIGIN}/%') <> {len(photos)}
    OR (SELECT count(*) FROM seller WHERE logo LIKE '{ORIGIN}/%' AND banner LIKE '{ORIGIN}/%') <> {len(sellers)}
    OR EXISTS (SELECT 1 FROM image WHERE url LIKE '{CDN}%')
    OR EXISTS (SELECT 1 FROM product WHERE thumbnail LIKE '{CDN}%') THEN
    RAISE EXCEPTION 'Unexpected fixture or seed contents; transaction rolled back';
  END IF;
END
$check$;
COMMIT;
"""
    (output / "lab-only.sql").write_text(guard + "\n".join(updates) + "\n" + checks)
    manifest = {
        "synthetic": True,
        "seedSha256": hashlib.sha256(seed_bytes).hexdigest(),
        "assets": files,
        "photos": len(photos),
        "sellers": len(sellers),
        "origin": ORIGIN,
    }
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"{len(files)} synthetic assets; SQL generated, not executed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--synthetic", action="store_true", required=True)
    args = parser.parse_args()
    prepare(args.seed, args.output)


if __name__ == "__main__":
    main()
