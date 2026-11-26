"""Frozen backend entry point; static UI and API share a random loopback port."""
import os
import sys
import socket
import threading
from pathlib import Path
import uvicorn
from fastapi.staticfiles import StaticFiles
from main import app

def main():
    root = Path(getattr(sys, '_MEIPASS', Path(__file__).resolve().parent))
    static = Path(os.environ.get('TIANDA_STATIC_DIR', str(root / 'web')))
    app.mount('/', StaticFiles(directory=str(static), html=True), name='web')
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    sock.listen(128)
    print(f'TIANDA_PORT={sock.getsockname()[1]}', flush=True)
    server = uvicorn.Server(uvicorn.Config(app, access_log=False, log_level='warning'))
    # Parent closes stdin on normal exit or crash; do not orphan the service.
    def watch_parent():
        sys.stdin.buffer.read()
        os._exit(0)
    threading.Thread(target=watch_parent, daemon=True).start()
    server.run(sockets=[sock])

if __name__ == '__main__':
    main()
