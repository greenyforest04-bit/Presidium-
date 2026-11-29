"""Convert poetry.lock into a pip requirements file pinned to the locked versions.

Usage: python lock2req.py path/to/poetry.lock > requirements.lock.txt
"""
from __future__ import annotations

import sys
import tomllib

from packaging.markers import Marker
from packaging.utils import canonicalize_name
from packaging.version import Version

MARKER_ENV = {
    "implementation_name": "cpython",
    "implementation_version": "3.12.16",
    "os_name": "posix",
    "platform_machine": "x86_64",
    "platform_python_implementation": "CPython",
    "platform_release": "7.0.0-44-generic",
    "platform_system": "Linux",
    "platform_version": "#44-Ubuntu SMP PREEMPT_DYNAMIC",
    "python_full_version": "3.12.16",
    "python_version": "3.12",
    "sys_platform": "linux",
    "extra": "",
}

WANTED_GROUPS = {"main", "dev"}


def applies(markers, python_versions: str | None, groups: set[str]) -> bool:
    if python_versions and python_versions.strip() != "*":
        # Poetry spec like ">=3.11,<3.13"; packaging can evaluate a SpecifierSet.
        from packaging.specifiers import SpecifierSet

        if not SpecifierSet(python_versions).contains("3.12.16", prereleases=True):
            return False
    if not markers:
        return True
    if isinstance(markers, dict):
        # Poetry stores per-group markers; a group missing from the dict means the
        # package is needed there unconditionally (extra markers cover only some
        # groups, e.g. pytest is a dev dep but a "bench" extra of main).
        for group in groups & WANTED_GROUPS:
            marker = markers.get(group)
            if marker is None or Marker(marker).evaluate(MARKER_ENV):
                return True
        return False
    return Marker(markers).evaluate(MARKER_ENV)


def main() -> None:
    path = sys.argv[1]
    with open(path, "rb") as handle:
        data = tomllib.load(handle)

    chosen: dict[str, tuple[Version, str]] = {}
    for package in data.get("package", []):
        groups = set(package.get("groups") or [])
        if not groups & WANTED_GROUPS:
            continue
        if package.get("optional"):
            continue
        name = canonicalize_name(package["name"])
        if not applies(package.get("markers"), package.get("python-versions"), groups):
            continue
        version = Version(package["version"])
        # When several locked variants exist, keep the highest that applies.
        if name in chosen and chosen[name][0] >= version:
            continue
        chosen[name] = (version, package["name"])

    for name in sorted(chosen):
        version, original = chosen[name]
        print(f"{original}=={version}")


if __name__ == "__main__":
    main()