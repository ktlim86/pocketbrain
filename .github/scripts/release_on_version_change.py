#!/usr/bin/env python3
"""Create a version tag and release when a push to main changes the package version.

Uses only the Python standard library. GitHub context values must arrive
through environment variables, not through workflow script interpolation.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any


VERSION_RE = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+$")
ZERO_SHA = "0" * 40
DEFAULT_MANIFESTS = (
    "plugin.json",
    "gemini-extension.json",
    ".antigravity/plugin.json",
    ".claude-plugin/plugin.json",
    ".claude-plugin/marketplace.json",
    ".codex-plugin/plugin.json",
    ".cursor-plugin/plugin.json",
    ".cursor-plugin/marketplace.json",
    ".github/plugin.json",
    ".github/plugin/plugin.json",
    ".grok-plugin/plugin.json",
    ".plugin/plugin.json",
)


class ReleaseError(Exception):
    """A release check failed and the workflow must stop."""


def run(command: list[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    """Run a command and return the completed process."""
    result = subprocess.run(command, capture_output=True, text=True, check=False)
    if check and result.returncode != 0:
        raise ReleaseError(result.stderr.strip() or f"command failed: {' '.join(command)}")
    return result


def read_version_from_text(path: str, text: str) -> str | None:
    """Read a package version from apm.yml, pyproject.toml, or package.json text."""
    name = Path(path).name
    if name == "package.json":
        payload = json.loads(text)
        version = payload.get("version")
        return str(version) if version else None
    if name == "pyproject.toml":
        match = re.search(r'(?m)^version\s*=\s*["\']([^"\']+)["\']', text)
        return match.group(1) if match else None
    match = re.search(r'(?m)^version:\s*["\']?([^"\'\s]+)["\']?\s*$', text)
    return match.group(1) if match else None


def versions_in_json(payload: Any) -> list[str]:
    """Collect version strings from a plugin manifest object."""
    found: list[str] = []
    if isinstance(payload, dict):
        if "version" in payload and isinstance(payload["version"], str):
            found.append(payload["version"])
        for value in payload.values():
            found.extend(versions_in_json(value))
    elif isinstance(payload, list):
        for item in payload:
            found.extend(versions_in_json(item))
    return found


def changelog_section(changelog: str, version: str) -> str:
    """Return the changelog section for vX.Y.Z, including its heading."""
    heading = f"## v{version}"
    start = changelog.find(heading)
    if start < 0:
        raise ReleaseError(f"CHANGELOG.md has no section for v{version}")
    rest = changelog[start + len(heading) :]
    next_heading = re.search(r"(?m)^## ", rest)
    end = start + len(heading) + (next_heading.start() if next_heading else len(rest))
    return changelog[start:end].rstrip() + "\n"


def plan_release(
    *,
    before_sha: str,
    head_sha: str,
    before_version: str | None,
    head_version: str | None,
    manifests: dict[str, list[str]],
    changelog: str,
    tag_commit: str | None,
    release_exists: bool,
) -> dict[str, str]:
    """Decide whether to create a tag, create only a release, or do nothing.

    The decision uses the version change, not merely whether a tag is missing.
    """
    if not head_version:
        return {"action": "noop", "reason": "no package version"}
    first_push = before_sha == ZERO_SHA or set(before_sha) == {"0"}
    if not first_push and before_version == head_version:
        return {"action": "noop", "reason": "package version did not change"}
    if not VERSION_RE.match(head_version):
        raise ReleaseError(f"package version is not a valid X.Y.Z version: {head_version}")
    for path, versions in manifests.items():
        if not versions:
            raise ReleaseError(f"manifest {path} has no version")
        if any(item != head_version for item in versions):
            raise ReleaseError(
                f"manifest {path} version {versions[0]} does not match package version {head_version}"
            )
    notes = changelog_section(changelog, head_version)
    tag = f"v{head_version}"
    if tag_commit:
        if tag_commit != head_sha:
            raise ReleaseError(
                f"tag {tag} already points at {tag_commit}, not {head_sha}; refusing to move it"
            )
        if release_exists:
            return {"action": "noop", "reason": f"tag {tag} and release already exist", "tag": tag}
        return {
            "action": "release_only",
            "reason": f"tag {tag} exists on this commit and the release is missing",
            "tag": tag,
            "notes": notes,
            "version": head_version,
        }
    return {
        "action": "tag_and_release",
        "reason": f"package version changed to {head_version}",
        "tag": tag,
        "notes": notes,
        "version": head_version,
    }


def git_show(sha: str, path: str) -> str | None:
    """Return file text at a commit, or None when the file is absent."""
    result = run(["git", "show", f"{sha}:{path}"], check=False)
    if result.returncode != 0:
        return None
    return result.stdout


def tag_commit(tag: str) -> str | None:
    """Return the commit a tag points at, or None when the tag is absent."""
    result = run(["git", "rev-parse", f"{tag}^{{}}"], check=False)
    if result.returncode != 0:
        return None
    return result.stdout.strip()


def release_exists(tag: str) -> bool:
    """Return True when a GitHub release already exists for the tag."""
    result = run(["gh", "release", "view", tag], check=False)
    return result.returncode == 0


def create_annotated_tag(tag: str, sha: str) -> None:
    """Create and push an annotated tag. Never move an existing tag."""
    if tag_commit(tag):
        raise ReleaseError(f"tag {tag} already exists; refusing to move or overwrite it")
    run(["git", "tag", "-a", tag, sha, "-m", tag])
    run(["git", "push", "origin", f"refs/tags/{tag}"])


def create_release(tag: str, notes: str) -> None:
    """Publish a release whose body is the changelog section."""
    notes_path = Path("release-notes.md")
    notes_path.write_text(notes, encoding="utf-8")
    run(
        [
            "gh",
            "release",
            "create",
            tag,
            "--title",
            tag,
            "--notes-file",
            str(notes_path),
            "--verify-tag",
        ]
    )


def load_manifest_versions(sha: str, paths: list[str]) -> dict[str, list[str]]:
    """Read version strings from each configured manifest at a commit."""
    found: dict[str, list[str]] = {}
    for path in paths:
        text = git_show(sha, path)
        if text is None:
            raise ReleaseError(f"manifest {path} is missing at {sha}")
        found[path] = versions_in_json(json.loads(text))
    return found


def main() -> int:
    """Run the release decision for the pushed commit."""
    head_sha = os.environ.get("GITHUB_SHA", "").strip()
    before_sha = os.environ.get("BEFORE_SHA", "").strip()
    version_file = os.environ.get("VERSION_FILE", "apm.yml").strip()
    manifest_list = os.environ.get("MANIFEST_LIST", ",".join(DEFAULT_MANIFESTS)).strip()
    if not head_sha or not before_sha:
        print("GITHUB_SHA and BEFORE_SHA must be set", file=sys.stderr)
        return 2
    manifests = [item for item in manifest_list.split(",") if item]
    try:
        head_text = git_show(head_sha, version_file)
        head_version = read_version_from_text(version_file, head_text) if head_text else None
        if before_sha == ZERO_SHA or set(before_sha) == {"0"}:
            before_version = None
        else:
            before_text = git_show(before_sha, version_file)
            before_version = (
                read_version_from_text(version_file, before_text) if before_text else None
            )
        changelog = git_show(head_sha, "CHANGELOG.md") or ""
        tag = f"v{head_version}" if head_version else ""
        plan = plan_release(
            before_sha=before_sha,
            head_sha=head_sha,
            before_version=before_version,
            head_version=head_version,
            manifests=load_manifest_versions(head_sha, manifests) if head_version else {},
            changelog=changelog,
            tag_commit=tag_commit(tag) if tag else None,
            release_exists=release_exists(tag) if tag else False,
        )
        print(plan["reason"])
        if plan["action"] == "noop":
            return 0
        if plan["action"] == "tag_and_release":
            create_annotated_tag(plan["tag"], head_sha)
        if plan["action"] in {"tag_and_release", "release_only"}:
            create_release(plan["tag"], plan["notes"])
        return 0
    except ReleaseError as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
