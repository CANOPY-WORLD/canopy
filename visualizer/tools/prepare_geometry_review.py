"""Prepare the independent, local-only Geometry companion for the London review."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tarfile

from build_pages import ROOT, bounded

PIN = ROOT / 'scenario/imperial_corridor_8km/presentation/geometry-review.json'


def verify(root, name, expected):
    path = bounded(root, name)
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f'Unexpected geometry file: {name}')


def prepare(viewer, source, output):
    pin = json.loads(PIN.read_text())
    if output.exists() or output.resolve().is_relative_to(ROOT.resolve()):
        raise ValueError('Choose a new directory outside the Canopy repository and Pages artifact')
    verify(source, 'status.json', pin['catalogueSHA256'])
    catalogue = json.loads((source / 'status.json').read_bytes())
    cells, landmarks = catalogue['cells'], catalogue['landmarks']
    if (catalogue['tag'] != pin['release'] or catalogue['origin'] != pin['originLatLon']
            or len(cells) != pin['cells'] or sum(c['status'] != 'core' for c in cells) != pin['outerCells']
            or sum(not m.get('core') for m in landmarks) != pin['outerLandmarks']):
        raise ValueError('Unexpected London catalogue')
    files = {c['file']: c['sha'] for c in cells + landmarks}
    for cell in cells:
        for layer in ('realm', 'details'):
            files[cell[layer]] = cell[layer + 'Sha']
    for name, digest in files.items():
        verify(source, name, digest)
    # Export just the reviewed public Git tree. Never serve a checkout or its history.
    output.mkdir(parents=True)
    revision = pin['viewerRevision']
    with subprocess.Popen(['git', '-C', str(viewer), 'archive', revision], stdout=subprocess.PIPE) as archive:
        with tarfile.open(fileobj=archive.stdout, mode='r|') as tree:
            tree.extractall(output, filter='data')
        if archive.wait():
            raise ValueError('Unable to export revision ' + revision)
    loader = output / 'london/source.js'
    content = loader.read_text()
    if pin['catalogueSHA256'] not in content or pin['revision'] not in content:
        raise ValueError('Geometry viewer does not match the Scenario pin')
    content, count = re.subn(r'const hosts = \[.*?\];',
        "const hosts = [new URL('../atlas/', import.meta.url).href];", content, flags=re.S)
    if count != 1:
        raise ValueError('Unknown Geometry loader')
    # Only catalogue entries and the viewer's separately pinned dependencies are needed.
    files.update(re.findall(r"'([^']+)':'([0-9a-f]{64})'", content))
    for name, digest in files.items():
        path = bounded(output / 'atlas', name)
        path.parent.mkdir(parents=True, exist_ok=True)
        data = bounded(source, name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('Invalid asset ' + name)
        path.write_bytes(data)
    for notice in ('README.md', 'THIRD_PARTY.md'):
        (output / 'atlas' / notice).write_bytes((source / notice).read_bytes())
    loader.write_text(content)
    print(f"Verified {len(files)} source files, {len(cells)} cells and {len(landmarks)} landmarks")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('viewer', 'source', 'output'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    prepare(args.viewer, args.source, args.output)
