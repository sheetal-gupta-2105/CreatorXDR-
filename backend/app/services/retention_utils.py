from datetime import datetime, timezone
from pathlib import Path
import tempfile
from typing import Callable

from flask import current_app, has_app_context


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def validate_storage_dir(
    storage_path: str | Path,
    *,
    allowed_base_dir: str | Path | None = None,
    base_config_key: str | None = None,
    protected_config_keys: tuple[str, ...] = (),
) -> Path:
    """Validate and resolve a storage directory against boundary and overlap rules."""
    if not storage_path or not str(storage_path).strip():
        raise ValueError("Storage path must not be empty.")

    raw_path = Path(storage_path)
    if raw_path.is_symlink():
        raise ValueError("Storage path must not be a symlink.")

    storage_dir = raw_path.resolve()

    if storage_dir == storage_dir.parent:
        raise ValueError("Storage path must not be a filesystem root.")

    if storage_dir.exists() and not storage_dir.is_dir():
        raise ValueError("Storage path must be a directory.")

    if has_app_context():
        for protected_key in protected_config_keys:
            protected_val = current_app.config.get(protected_key)
            if protected_val:
                protected_dir = Path(protected_val).resolve()
                if (
                    storage_dir == protected_dir
                    or storage_dir.is_relative_to(protected_dir)
                    or protected_dir.is_relative_to(storage_dir)
                ):
                    raise ValueError(
                        f"Storage path must not overlap with {protected_key}."
                    )

    allowed_bases: list[Path] = []
    if allowed_base_dir is not None:
        base_raw = Path(allowed_base_dir)
        if base_raw.is_symlink():
            raise ValueError("Allowed base directory must not be a symlink.")
        allowed_bases.append(base_raw.resolve())
    elif has_app_context():
        configured_base = (
            current_app.config.get(base_config_key) if base_config_key else None
        )
        if configured_base:
            allowed_bases.append(Path(configured_base).resolve())
        else:
            app_storage_base = (
                Path(current_app.root_path).parent / "storage"
            ).resolve()
            allowed_bases.append(app_storage_base)
            if current_app.config.get("TESTING"):
                allowed_bases.append(Path(tempfile.gettempdir()).resolve())

    if allowed_bases and not any(
        storage_dir != base and storage_dir.is_relative_to(base)
        for base in allowed_bases
    ):
        raise ValueError(
            "Storage path is outside the allowed storage boundary."
        )

    return storage_dir


def safe_resolve_storage_file(storage_dir: Path, filename: str) -> Path | None:
    """Resolve a stored single-segment filename strictly inside storage_dir."""
    if not filename or Path(filename).name != filename:
        return None

    candidate = storage_dir / filename
    if candidate.is_symlink():
        return None

    resolved = candidate.resolve()
    if resolved.parent != storage_dir:
        return None

    return resolved


def cleanup_orphan_files(
    storage_dir: Path,
    *,
    referenced_filenames: set[str],
    is_referenced_fn: Callable[[str], bool],
    allowed_extensions: tuple[str, ...] | None = None,
    orphan_grace_seconds: int = 3600,
    current_time: datetime,
    dry_run: bool = False,
    logger=None,
) -> tuple[int, int]:
    """
    Safely remove unreferenced files older than orphan_grace_seconds inside storage_dir.
    Returns (orphans_deleted, skipped).
    """
    if not storage_dir.is_dir():
        return 0, 0

    orphans_deleted = 0
    skipped = 0
    orphan_cutoff_ts = ensure_utc(current_time).timestamp() - orphan_grace_seconds

    for entry in storage_dir.iterdir():
        if entry.is_symlink() or not entry.is_file():
            continue
        if entry.resolve().parent != storage_dir:
            continue
        if entry.name in referenced_filenames:
            continue
        if allowed_extensions and not entry.name.endswith(allowed_extensions):
            continue

        try:
            if entry.stat().st_mtime > orphan_cutoff_ts:
                continue
        except OSError:
            skipped += 1
            continue

        if is_referenced_fn(entry.name):
            skipped += 1
            continue

        if not dry_run:
            if entry.is_symlink() or not entry.is_file():
                skipped += 1
                continue
            try:
                entry.unlink(missing_ok=True)
            except OSError:
                if logger is not None:
                    logger.warning("Failed to delete orphaned storage file.")
                skipped += 1
                continue

        orphans_deleted += 1

    return orphans_deleted, skipped
