#!/usr/bin/env python3
"""Build a small, attribution-preserving XHYBRIS pilot pack from fr.wikipedia.org."""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import tarfile
import time
from urllib.error import HTTPError
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

API_URL = "https://fr.wikipedia.org/w/api.php"
USER_AGENT = "XHYBRIS-Nova-local-pack-builder/0.1 (research; contact via project repository)"
TARGET_DEFAULT = 3000
BATCH_SIZE = 50
MAX_RANDOM_BATCHES = 60


def api_call(params: dict[str, str | int]) -> dict:
    query = urllib.parse.urlencode({"format": "json", "formatversion": "2", **params})
    request = urllib.request.Request(
        f"{API_URL}?{query}",
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    for attempt in range(5):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.loads(response.read().decode("utf-8"))
        except HTTPError as error:
            if error.code != 429 or attempt == 4:
                raise
            retry_after = error.headers.get("Retry-After")
            delay = max(5, int(retry_after)) if retry_after and retry_after.isdigit() else 10 * (attempt + 1)
            print(f"API limitée (429), nouvelle tentative dans {delay}s...", flush=True)
            time.sleep(delay)
    raise RuntimeError("Échec inattendu de l’appel API")


def clean_text(value: str) -> str:
    text = re.sub(r"\s+", " ", value or "").strip()
    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    return text


def is_usable(page: dict) -> bool:
    title = page.get("title", "").strip()
    extract = clean_text(page.get("extract", ""))
    if not title or not extract or len(extract) < 180:
        return False
    lower_title = title.lower()
    lower_extract = extract.lower()
    if lower_title.startswith("liste ") or "homonymie" in lower_title:
        return False
    if lower_extract.startswith("cet article possède des homonymes"):
        return False
    return True


def collect_random_titles(target: int) -> list[str]:
    titles: list[str] = []
    seen: set[str] = set()

    for _ in range(MAX_RANDOM_BATCHES):
        data = api_call({
            "action": "query",
            "list": "random",
            "rnnamespace": 0,
            "rnlimit": 500,
        })
        for page in data.get("query", {}).get("random", []):
            title = page.get("title", "").strip()
            if title and title not in seen:
                seen.add(title)
                titles.append(title)
        if len(titles) >= target * 2:
            break
        time.sleep(0.2)
    return titles


def fetch_pages(titles: list[str]) -> list[dict]:
    pages: list[dict] = []
    for start in range(0, len(titles), BATCH_SIZE):
        batch = titles[start:start + BATCH_SIZE]
        data = api_call({
            "action": "query",
            "prop": "extracts|info",
            "exintro": 1,
            "explaintext": 1,
            "exchars": 3500,
            "inprop": "url",
            "titles": "|".join(batch),
        })
        pages.extend(data.get("query", {}).get("pages", []))
        time.sleep(0.15)
    return pages


def make_document(page: dict, pack_version: str) -> dict:
    title = clean_text(page["title"])
    text = clean_text(page["extract"])
    page_id = str(page.get("pageid", ""))
    return {
        "id": f"wikipedia-fr-{page_id}",
        "title": title,
        "text": text,
        "category": "encyclopedie-generale",
        "language": "fr",
        "source": "Wikipédia francophone",
        "sourceUrl": page.get("fullurl") or f"https://fr.wikipedia.org/wiki/{urllib.parse.quote(title.replace(' ', '_'))}",
        "license": "CC BY-SA 4.0 / GFDL (selon le contenu source)",
        "packVersion": pack_version,
    }


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--target", type=int, default=TARGET_DEFAULT)
    args = parser.parse_args()
    if args.target < 100 or args.target > 10000:
        raise SystemExit("--target doit être compris entre 100 et 10000")

    pack_version = datetime.now(timezone.utc).strftime("%Y.%m.%d-pilot")
    args.output.mkdir(parents=True, exist_ok=True)
    print(f"Collecte de titres aléatoires Wikipédia (cible: {args.target})...", flush=True)
    titles = collect_random_titles(args.target)
    print(f"Titres collectés: {len(titles)}", flush=True)
    pages = fetch_pages(titles)
    documents: list[dict] = []
    seen_ids: set[str] = set()
    for page in pages:
        if not is_usable(page):
            continue
        document = make_document(page, pack_version)
        if document["id"] in seen_ids:
            continue
        seen_ids.add(document["id"])
        documents.append(document)
        if len(documents) >= args.target:
            break

    if len(documents) < args.target:
        print(f"Avertissement: seulement {len(documents)} fiches utilisables.", file=sys.stderr)

    docs_path = args.output / "documents.ndjson"
    with docs_path.open("w", encoding="utf-8") as handle:
        for document in documents:
            handle.write(json.dumps(document, ensure_ascii=False, separators=(",", ":")) + "\n")

    license_path = args.output / "LICENSES.txt"
    license_path.write_text(
        "XHYBRIS Nova — pack pilote Wikipédia francophone\n\n"
        "Les textes proviennent de Wikipédia francophone et sont réutilisés selon les\n"
        "conditions indiquées par Wikimedia: CC BY-SA 4.0 et GFDL selon les contenus.\n"
        "Chaque fiche conserve son titre et son URL source dans documents.ndjson.\n\n"
        "Sources:\n"
        "- https://fr.wikipedia.org/\n"
        "- https://dumps.wikimedia.org/legal.html\n",
        encoding="utf-8",
    )

    manifest = {
        "id": "xhybris-library-wikipedia-fr-pilot",
        "name": "Librairie XHYBRIS — Wikipédia francophone (pilote)",
        "version": pack_version,
        "kind": "library",
        "language": "fr",
        "documentCount": len(documents),
        "contentType": "plain-text-records",
        "imagesIncluded": False,
        "source": "Wikipédia francophone",
        "sourceUrl": "https://fr.wikipedia.org/",
        "licenseUrl": "https://dumps.wikimedia.org/legal.html",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "files": {
            "documents": "documents.ndjson",
            "licenses": "LICENSES.txt",
        },
    }
    manifest_path = args.output / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    archive_path = args.output.with_suffix(".tar.gz")
    with tarfile.open(archive_path, "w:gz") as archive:
        for path in (manifest_path, docs_path, license_path):
            archive.add(path, arcname=path.name)

    manifest["files"]["archive"] = archive_path.name
    manifest["sizes"] = {
        "documentsBytes": docs_path.stat().st_size,
        "archiveBytes": archive_path.stat().st_size,
        "manifestBytes": manifest_path.stat().st_size,
    }
    manifest["sha256"] = {
        "documents": sha256(docs_path),
        "archive": sha256(archive_path),
    }
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"Fiches préparées: {len(documents)}", flush=True)
    print(f"NDJSON: {docs_path} ({docs_path.stat().st_size} octets)", flush=True)
    print(f"Archive: {archive_path} ({archive_path.stat().st_size} octets)", flush=True)
    print(f"SHA-256 archive: {manifest['sha256']['archive']}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
