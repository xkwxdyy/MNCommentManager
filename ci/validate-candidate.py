#!/usr/bin/env python3
"""Validate a local .mnaddon candidate without uploading, deploying, or installing it."""

import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import stat
import zipfile

POLICY = json.loads((Path(__file__).resolve().parents[1] / "build/payload-policy.json").read_text(encoding="utf-8"))
BLOCKED_SCRIPT = re.compile(POLICY["blockedScript"], re.IGNORECASE)
EMPTY_DEV_CONFIG = re.compile(POLICY["emptyDevConfig"])
DEV_CONFIG = "WebDevServerConfig.js"


def protected_part(part):
    return part.lower() in {".git", "cursor"} or part.lower().startswith(".cursor")


def unsafe_name(value):
    name = PurePosixPath(value)
    return (not value or value == "." or name.is_absolute() or value != name.as_posix()
            or ".." in name.parts or "\\" in value or ":" in value
            or any(ord(char) < 32 for char in value))


def check_payload_path(value):
    if not isinstance(value, str) or unsafe_name(value):
        raise ValueError(f"Invalid payload path: {value}")
    if BLOCKED_SCRIPT.search(value) or any(
        part.startswith(".") or part in POLICY["blockedNames"] or part.endswith(tuple(POLICY["blockedSuffixes"]))
        for part in value.lower().split("/")
    ):
        raise ValueError(f"Forbidden payload path: {value}")


def check_release_dev_config(content):
    if not EMPTY_DEV_CONFIG.fullmatch(content.decode("utf-8").strip()):
        raise ValueError("WebDevServerConfig.js must return an empty URL in release packages")


def local_path(root, value):
    path = Path(value)
    if path.is_absolute() or ".." in path.parts or "\\" in str(value) or any(protected_part(part) for part in path.parts):
        raise ValueError("Expected a repository-relative path")
    current = root
    for part in path.parts:
        current = current / part
        if current.is_symlink():
            raise ValueError("Symbolic links are forbidden")
    resolved = current.resolve(strict=True)
    if resolved != root and root not in resolved.parents:
        raise ValueError("Path escapes the repository")
    return resolved


def source_files(root):
    files = set()
    def visit(directory):
        entries = list(directory.iterdir())
        # Reject protected names before inspecting or descending into any entry.
        for path in entries:
            check_payload_path(path.relative_to(root).as_posix())
        for path in entries:
            mode = path.lstat().st_mode
            if stat.S_ISLNK(mode):
                raise ValueError("Symbolic links are forbidden")
            if stat.S_ISDIR(mode):
                visit(path)
            elif stat.S_ISREG(mode):
                files.add(path.relative_to(root).as_posix())
            else:
                raise ValueError("Source entries must be regular files or directories")
    visit(root)
    return files


def payload_targets(root):
    source_files(local_path(root, "src"))
    mapping = json.loads(local_path(root, "build/payload.json").read_text(encoding="utf-8"))
    if not isinstance(mapping, list) or not mapping:
        raise ValueError("Expected a nonempty payload mapping")
    targets = []
    dev_source = None
    for entry in mapping:
        source, target = entry["source"], entry["target"]
        check_payload_path(source)
        check_payload_path(target)
        if not source.startswith("src/") or source.startswith("src/web-dist/") != target.startswith("web-dist/"):
            raise ValueError("Invalid payload source")
        if not source.startswith("src/web-dist/") and not local_path(root, source).is_file():
            raise ValueError(f"Expected regular payload source: {source}")
        targets.append(target)
        if target == DEV_CONFIG:
            dev_source = source
    if sorted(set(targets)) != targets:
        raise ValueError("Duplicate or unsorted payload targets")
    if dev_source is None:
        raise ValueError(f"Missing {DEV_CONFIG} in payload mapping")
    check_release_dev_config(local_path(root, dev_source).read_bytes())
    return set(targets)


def validate(root, archive, manifest, source_root):
    root = root.resolve(strict=True)
    archive = local_path(root, archive)
    manifest = local_path(root, manifest)
    source_root = local_path(root, source_root)
    if archive.suffix != ".mnaddon" or not source_root.is_dir():
        raise ValueError("Expected a .mnaddon archive and a source directory")
    expected_files = payload_targets(root)
    if source_files(source_root) != expected_files:
        raise ValueError("Staged file set differs from the payload mapping")
    expected = json.loads(manifest.read_text(encoding="utf-8"))
    with zipfile.ZipFile(archive) as package:
        files = [item for item in package.infolist() if not item.is_dir()]
        if not files or len(files) > 10000 or sum(item.file_size for item in files) > 512 * 1024 * 1024:
            raise ValueError("Unexpected archive size")
        names = [item.filename for item in files]
        if len(names) != len(set(names)) or "mnaddon.json" not in names:
            raise ValueError("Duplicate archive entries or missing root manifest")
        for item in package.infolist():
            name = item.filename[:-1] if item.is_dir() else item.filename
            check_payload_path(name)
            if stat.S_ISLNK(item.external_attr >> 16) or item.file_size > 128 * 1024 * 1024:
                raise ValueError("Archive symlinks and oversized entries are forbidden")
        if set(names) != expected_files:
            raise ValueError("Archive/source file set differs")
        check_release_dev_config(package.read(DEV_CONFIG))
        for item in files:
            source = local_path(source_root, item.filename)
            if not source.is_file() or hashlib.sha256(package.read(item)).digest() != hashlib.sha256(source.read_bytes()).digest():
                raise ValueError("Archive/source byte parity failed")
        packaged = json.loads(package.read("mnaddon.json").decode("utf-8"))
        for key in ["addonid", "version"]:
            if not isinstance(expected.get(key), str) or not expected[key] or packaged.get(key) != expected[key]:
                raise ValueError("Candidate identity/version differs from source")
    return {"archive": str(archive.relative_to(root)), "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
            "file_count": len(files), "addonid": expected["addonid"], "version": expected["version"],
            "archive_source_parity": True, "device_acceptance": "pending"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", required=True)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--source-root", required=True)
    args = parser.parse_args()
    print(json.dumps(validate(Path(__file__).resolve().parents[1], args.archive, args.manifest, args.source_root), ensure_ascii=False))


if __name__ == "__main__":
    main()
