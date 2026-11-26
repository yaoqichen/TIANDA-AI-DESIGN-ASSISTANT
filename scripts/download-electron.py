"""Optional mirror download, verified against Electron's npm-shipped SHA-256 manifest."""
import concurrent.futures
import hashlib
import json
import urllib.request
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
package = root / 'node_modules/electron'
version = json.loads((package / 'package.json').read_text())['version']
name = f'electron-v{version}-win32-x64.zip'
checksums = json.loads((package / 'checksums.json').read_text())
expected = checksums[name]
url = f'https://cdn.npmmirror.com/binaries/electron/{version}/{name}'
cache = root / 'build/downloads'
cache.mkdir(parents=True, exist_ok=True)
with urllib.request.urlopen(urllib.request.Request(url, headers={'Range': 'bytes=0-0'}), timeout=30) as response:
    if response.status != 206:
        raise RuntimeError('Mirror does not support ranged downloads')
    total = int(response.headers['Content-Range'].split('/')[-1])
chunk = 2 * 1024 * 1024

def part(index):
    start = index * chunk
    end = min(start + chunk, total) - 1
    path = cache / f'{name}.part-{index}'
    if path.exists() and path.stat().st_size == end-start+1:
        return path
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={'Range': f'bytes={start}-{end}'})
            with urllib.request.urlopen(request, timeout=60) as response:
                if response.status != 206 or response.headers.get('Content-Range') != f'bytes {start}-{end}/{total}':
                    raise RuntimeError('Incorrect download range')
                content = response.read()
            if len(content) != end-start+1:
                raise RuntimeError('Incomplete range')
            path.write_bytes(content)
            return path
        except Exception:
            if attempt == 2:
                raise

count = (total + chunk - 1) // chunk
with concurrent.futures.ThreadPoolExecutor(max_workers=24) as pool:
    futures = [pool.submit(part, i) for i in range(count)]
    for done, future in enumerate(concurrent.futures.as_completed(futures), 1):
        future.result()
        if done % 8 == 0 or done == count:
            print(f'Electron download: {done}/{count} chunks', flush=True)
archive = cache / name
digest = hashlib.sha256()
with archive.open('wb') as output:
    for i in range(count):
        data = (cache / f'{name}.part-{i}').read_bytes()
        digest.update(data)
        output.write(data)
if digest.hexdigest() != expected:
    raise RuntimeError('Electron SHA-256 verification failed; refusing to extract')
with zipfile.ZipFile(archive) as zipped:
    target = (package / 'dist').resolve()
    for entry in zipped.namelist():
        if not (target / entry).resolve().is_relative_to(target):
            raise RuntimeError('Unsafe archive path')
    zipped.extractall(target)
(package / 'path.txt').write_text('electron.exe', encoding='utf-8')
print('Electron downloaded, SHA-256 verified, and extracted.', flush=True)
