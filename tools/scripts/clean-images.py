#!/usr/bin/env python3
"""Imágenes de AgeStyles en el VPS: quedan la versión actual y las dos anteriores de cada servicio.

  clean-images.py           enseña qué quedaría y qué se borraría
  clean-images.py --apply   lo borra

Norma de Ernesto (2 ene 2027), para pasar al cerrar cada publicación. Nunca toca una imagen que use
un contenedor, aunque esté parado, ni las de otros proyectos.
"""
import re
import subprocess
import sys

KEEP = 3
FAMILY = {
    "commerce-api": "API",
    "buyer-web": "Tienda",
    "business-web": "Negocio",
    "seller-web": "Negocio",
    "storefront-web": "Catálogo",
}


def docker(*args):
    return subprocess.run(["docker", *args], check=True, capture_output=True, text=True).stdout.split("\n")


used = {line for c in docker("ps", "-aq") if c for line in docker("inspect", "-f", "{{.Image}}", c) if line}
images = {}
for image in {i for i in docker("image", "ls", "-q", "--no-trunc") if i}:
    created, _, names = docker("image", "inspect", image, "-f", '{{.Created}}|{{join .RepoTags " "}} {{join .RepoDigests " "}}')[0].partition("|")
    names = names.split()
    repos = {re.split(r"[:@]", name)[0] for name in names}
    found = {re.fullmatch(r"(?:ghcr\.io/ernestoartime/agestyles-|agestyles/)([a-z-]+)", repo) for repo in repos}
    # Every one of its names has to be ours, and of the same service.
    families = {FAMILY.get(m.group(1)) if m else None for m in found}
    if len(families) == 1 and None not in families:
        images.setdefault(families.pop(), []).append((created, image, names))

for family, rows in sorted(images.items()):
    rows.sort(reverse=True)
    recent = {image for _, image, _ in rows[:KEEP]}
    for created, image, names in rows:
        stays = image in recent or image in used
        label = next((n for n in names if "rollback" not in n), names[0])
        print(f"{'queda ' if stays else 'borra '} {family:9} {created[:16]} {label[:100]}")
        if not stays and "--apply" in sys.argv:
            for name in names:
                subprocess.run(["docker", "rmi", name], capture_output=True)
