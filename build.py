"""Build the static site and package its corresponding source for download."""

from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from shutil import copyfile
from urllib.request import urlopen
from zipfile import ZIP_DEFLATED, ZipFile

IRS = "https://www.irs.gov/pub/irs-prior/"
PDF_LIB = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/"
PDF_ASSETS = {
    "1040.pdf": (IRS + "f1040--2025.pdf", "3d31c226df0d189ced80e039d01cf0f8820c1019681a0f0ca6264de277b7e982"),
    "1a.pdf": (IRS + "f1040s1a--2025.pdf", "64f97b38ff4218e2f188fd55a8aab7043556687487c82bbefe0b6dd1a956ecd4"),
    "2441.pdf": (IRS + "f2441--2025.pdf", "6c3c2d19163fa4c4de829abf9a89b43f08b4f4f3cb169740fc7da43e914269ce"),
    "s3.pdf": (IRS + "f1040s3--2025.pdf", "008cfd3fe3ebd0860452069b90fd0a3d53dda6dd8a5d870278370aa899a63f82"),
    "8812.pdf": (IRS + "f1040s8--2025.pdf", "6936462d67e2309d14a795aa0b88ef613cc6d79617431cfda3a2edf44aea52db"),
    "eic.pdf": (IRS + "f1040sei--2025.pdf", "b6dab52511ece16e710899542d952db578bf6c872d2580ee6760fb88ed77c4ba"),
    "pdf-lib.mjs": (PDF_LIB + "dist/pdf-lib.esm.min.js", "72c052d97b4d5d9fa6cdbdcb7ad709f03d4ddb1122390cb3afeba4d88651d969"),
    "pdf-lib-LICENSE.md": (PDF_LIB + "LICENSE.md", "f2c9fc00fdb66eb99ac156ba52d734af66d8d309f65753ae809ad34ee2883bcb"),
}


def prepare_pdf_assets(destination):
    destination.mkdir(parents=True, exist_ok=True)
    for name, (url, digest) in PDF_ASSETS.items():
        target = destination / name
        if target.is_file() and sha256(target.read_bytes()).hexdigest() == digest:
            continue
        with urlopen(url, timeout=30) as response:
            data = response.read(2_000_000)
        if sha256(data).hexdigest() != digest:
            raise ValueError(f"Pinned asset {name} did not match its reviewed SHA-256")
        target.write_bytes(data)


root = Path(__file__).resolve().parent
parser = ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path, help="directory for the generated static files")
dist = parser.parse_args().output
dist.mkdir(parents=True, exist_ok=True)
assets = sorted(asset for asset in (root / "src").rglob("*") if asset.is_file())
for asset in assets:
    target = dist / asset.relative_to(root / "src")
    target.parent.mkdir(parents=True, exist_ok=True)
    copyfile(asset, target)

prepare_pdf_assets(dist / "return" / "assets")
source_files = assets + sorted((root / "test").glob("*.mjs"))
source_files += [root / name for name in ("LICENSE", "README.md", "build.py", ".gitignore")]
with ZipFile(dist / "tax-commons-source.zip", "w", compression=ZIP_DEFLATED) as archive:
    for source_file in source_files:
        archive.write(source_file, Path("tax-commons") / source_file.relative_to(root))
