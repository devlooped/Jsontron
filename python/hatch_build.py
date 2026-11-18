"""Packages files the repository keeps once, outside `python/`: the meta-schema and the license.

From a checkout they come from `../schemas` and `../license.txt`; the sdist holds copies, which
a wheel built from it uses.
"""

from pathlib import Path
from typing import Any

from hatchling.builders.hooks.plugin.interface import BuildHookInterface

META_SCHEMA = "jsontron-0.2.json"
LICENSE = "license.txt"


class SharedFilesHook(BuildHookInterface):  # type: ignore[type-arg]
    def initialize(self, version: str, build_data: dict[str, Any]) -> None:
        project = Path(self.root)
        meta_schema = self._find(
            project.parent / "schemas" / META_SCHEMA, project / "src" / "jsontron" / META_SCHEMA
        )
        license_file = self._find(project.parent / LICENSE, project / LICENSE)
        include = build_data["force_include"]
        if self.target_name == "wheel":
            include[str(meta_schema)] = f"jsontron/{META_SCHEMA}"
            if license_file.parent != project:  # a copy in the project is found as a license file
                build_data.setdefault("extra_metadata", {})[str(license_file)] = LICENSE
        else:
            include[str(meta_schema)] = f"src/jsontron/{META_SCHEMA}"
            include[str(license_file)] = LICENSE

    @staticmethod
    def _find(repository: Path, copy: Path) -> Path:
        for path in (repository, copy):
            if path.is_file():
                return path
        raise FileNotFoundError(f"Not found: {repository}")
