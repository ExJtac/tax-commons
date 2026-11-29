"""Build the static site and package its corresponding source for download."""

from argparse import ArgumentParser
from pathlib import Path
from shutil import copyfile
from zipfile import ZIP_DEFLATED, ZipFile

root = Path(__file__).resolve().parent
parser = ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path, help="directory for the generated static files")
dist = parser.parse_args().output
dist.mkdir(parents=True, exist_ok=True)
assets = sorted((root / "src").iterdir())
for asset in assets:
    copyfile(asset, dist / asset.name)

source_files = assets + sorted((root / "test").glob("*.mjs"))
source_files += [root / name for name in ("LICENSE", "README.md", "build.py", ".gitignore")]
with ZipFile(dist / "tax-commons-source.zip", "w", compression=ZIP_DEFLATED) as archive:
    for source_file in source_files:
        archive.write(source_file, Path("tax-commons") / source_file.relative_to(root))
