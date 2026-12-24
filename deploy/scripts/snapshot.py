"""Copy only regular files, check the database and every referenced attachment."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys

mode, target, *args = sys.argv[1:]
out = Path(target).resolve()


def readonly(path):
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)


def verify(directory):
    db = readonly(directory / "quicknote.db")
    try:
        if db.execute("pragma integrity_check").fetchall() != [("ok",)] or db.execute("pragma foreign_key_check").fetchone():
            raise ValueError("SQLite integrity check failed")
        for paths in db.execute("select file_path,thumbnail_path from attachments"):
            for name in filter(None, paths):
                file = (directory / name.lstrip("/")).resolve()
                if not file.is_relative_to(directory / "uploads") or not file.is_file():
                    raise ValueError("Missing or unsafe attachment")
    finally:
        db.close()
    result = {}
    for file in [directory / "quicknote.db", *(directory / "uploads").rglob("*")]:
        if file.is_symlink():
            raise ValueError("Symlinks are not supported")
        if file.is_file():
            with file.open("rb") as stream:
                result[str(file.relative_to(directory))] = hashlib.file_digest(stream, "sha256").hexdigest()
    return result


def copy_files(source):
    if out.is_relative_to(source.resolve()):
        raise ValueError("Nested target")
    shutil.copytree(source, out / "uploads", symlinks=True)


if mode == "backup":
    db = readonly(Path(os.environ["DB_PATH"]))
    dest = sqlite3.connect(out / "quicknote.db")
    try:
        db.backup(dest)
    finally:
        dest.close()
        db.close()
    copy_files(Path(os.environ["UPLOAD_DIR"]))
    manifest = verify(out)
    with (out / "manifest.json").open("x") as stream:
        json.dump(manifest, stream)
elif mode == "restore":
    source = Path(args[0]).resolve()
    expected = json.loads((source / "manifest.json").read_text())
    if verify(source) != expected:
        raise ValueError("Backup checksum mismatch")
    shutil.copyfile(source / "quicknote.db", out / "quicknote.db")
    copy_files(source / "uploads")
    if verify(out) != expected:
        raise ValueError("Restore checksum mismatch")
    print("OK")
else:
    raise ValueError("Unknown mode")
