#!/usr/bin/env python3
"""Unit tests for the version-change release planner."""

from __future__ import annotations

import unittest

from release_on_version_change import ReleaseError, changelog_section, plan_release


HEAD = "a" * 40
BEFORE = "b" * 40
CHANGELOG = """# Change log

## v1.2.0 (2026-12-29)

- Release notes.

## v1.1.0 (2026-12-29)

- Older notes.
"""
MANIFESTS = {
    "plugin.json": ["1.2.0"],
    ".claude-plugin/plugin.json": ["1.2.0"],
    ".claude-plugin/marketplace.json": ["1.2.0", "1.2.0"],
    ".cursor-plugin/plugin.json": ["1.2.0"],
    ".cursor-plugin/marketplace.json": ["1.2.0", "1.2.0"],
}


def plan(**overrides: object) -> dict[str, str]:
    """Build a release plan with default version-change inputs."""
    values: dict[str, object] = {
        "before_sha": BEFORE,
        "head_sha": HEAD,
        "before_version": "1.1.0",
        "head_version": "1.2.0",
        "manifests": MANIFESTS,
        "changelog": CHANGELOG,
        "tag_commit": None,
        "release_exists": False,
    }
    values.update(overrides)
    return plan_release(**values)  # type: ignore[arg-type]


class ReleasePlanTests(unittest.TestCase):
    """Cover the release decisions named by the owner rule."""

    def test_version_unchanged_creates_nothing(self) -> None:
        """Do not tag a later merge that left the package version alone."""
        result = plan(before_version="1.2.0", head_version="1.2.0")
        self.assertEqual(result["action"], "noop")
        self.assertIn("did not change", result["reason"])

    def test_version_changed_creates_tag_and_release(self) -> None:
        """Create the tag and release when the package version changed."""
        result = plan()
        self.assertEqual(result["action"], "tag_and_release")
        self.assertEqual(result["tag"], "v1.2.0")
        self.assertIn("## v1.2.0", result["notes"])
        self.assertNotIn("## v1.1.0", result["notes"])

    def test_tag_already_on_this_commit_and_release_exists(self) -> None:
        """Exit cleanly when the tag and release already exist on this commit."""
        result = plan(tag_commit=HEAD, release_exists=True)
        self.assertEqual(result["action"], "noop")

    def test_tag_on_this_commit_release_missing(self) -> None:
        """Create only the release when the tag already points at this commit."""
        result = plan(tag_commit=HEAD, release_exists=False)
        self.assertEqual(result["action"], "release_only")
        self.assertEqual(result["tag"], "v1.2.0")

    def test_tag_on_another_commit_fails(self) -> None:
        """Refuse to move a tag that points at a different commit."""
        with self.assertRaises(ReleaseError) as raised:
            plan(tag_commit=BEFORE, release_exists=True)
        self.assertIn("refusing to move", str(raised.exception))

    def test_missing_changelog_section_fails(self) -> None:
        """Fail when CHANGELOG.md has no section for the new version."""
        with self.assertRaises(ReleaseError) as raised:
            plan(changelog="## v1.1.0 (2026-12-29)\n\n- Older notes.\n")
        self.assertIn("no section for v1.2.0", str(raised.exception))

    def test_manifest_mismatch_fails(self) -> None:
        """Fail when a plugin manifest carries a different version."""
        with self.assertRaises(ReleaseError) as raised:
            plan(manifests={"plugin.json": ["1.1.0"]})
        self.assertIn("does not match", str(raised.exception))

    def test_first_push_with_zero_before_sha_releases(self) -> None:
        """Treat an all-zero before SHA as a first push with no previous version."""
        result = plan(before_sha="0" * 40, before_version=None)
        self.assertEqual(result["action"], "tag_and_release")

    def test_sha256_object_ids_create_tag_and_release(self) -> None:
        """Accept 64-character SHA-256 commit IDs when the package version changed."""
        result = plan(before_sha="b" * 64, head_sha="a" * 64)
        self.assertEqual(result["action"], "tag_and_release")
        self.assertEqual(result["tag"], "v1.2.0")

    def test_sha256_all_zero_before_sha_releases(self) -> None:
        """Treat a 64-character all-zero before value as a first push."""
        result = plan(before_sha="0" * 64, head_sha="a" * 64, before_version=None)
        self.assertEqual(result["action"], "tag_and_release")

    def test_sha256_unchanged_version_creates_nothing(self) -> None:
        """Do not tag a SHA-256 merge that left the package version alone."""
        result = plan(
            before_sha="b" * 64,
            head_sha="a" * 64,
            before_version="1.2.0",
            head_version="1.2.0",
        )
        self.assertEqual(result["action"], "noop")
        self.assertIn("did not change", result["reason"])

    def test_changelog_section_stops_at_next_heading(self) -> None:
        """Keep only the requested changelog section."""
        section = changelog_section(CHANGELOG, "1.2.0")
        self.assertTrue(section.startswith("## v1.2.0"))
        self.assertNotIn("v1.1.0", section)


if __name__ == "__main__":
    unittest.main()
