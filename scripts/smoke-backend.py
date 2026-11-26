"""Run the frozen backend without a developer PATH, including parent-exit cleanup."""
import os
import json
import subprocess
import threading
import queue
import urllib.request
import urllib.error
from pathlib import Path

root = Path(__file__).resolve().parents[1]
out = root / 'test-results'
out.mkdir(exist_ok=True)
work = out / '独立运行 空目录'
work.mkdir(exist_ok=True)
env = {k: v for k, v in os.environ.items() if not k.startswith(('OPENAI_', 'PYTHON', 'TIANDA_'))}
env.update(PATH=os.path.join(os.environ['SystemRoot'], 'System32'), OPENAI_API_KEY='', TIANDA_DESKTOP_TOKEN='frozen-test', PYTHONIOENCODING='utf-8')
env['TIANDA_DATA_DIR'] = str(out / 'frozen-studio')
exe = root / 'build/backend/tianda-backend/tianda-backend.exe'
report = {}
with (out / 'frozen-backend.log').open('w', encoding='utf-8') as log:
    process = subprocess.Popen([str(exe)], cwd=work, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True, encoding='utf-8', creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        lines = queue.Queue()
        threading.Thread(target=lambda: lines.put(process.stdout.readline()), daemon=True).start()
        first = lines.get(timeout=45).strip()
        assert first.startswith('TIANDA_PORT='), f'Backend did not start: {first}'
        origin = 'http://127.0.0.1:' + first.split('=')[1]
        import time
        for attempt in range(30):
            try:
                with urllib.request.urlopen(urllib.request.Request(origin+'/health',headers={'X-Tianda-Token':'frozen-test'}), timeout=1) as response:
                    report['health'] = json.load(response)
                break
            except urllib.error.URLError:
                time.sleep(.2)
        assert report['health']['configured'] is False
        with urllib.request.urlopen(origin,timeout=5) as response:
            html = response.read().decode()
            assert '天达 AI 设计前置助手' in html
            report['static_ui'] = True
        try:
            urllib.request.urlopen(origin+'/health',timeout=5)
            raise AssertionError('Unauthorized request accepted')
        except urllib.error.HTTPError as error:
            assert error.code == 403
            report['unauthorized'] = error.code
        process.stdin.close()
        process.wait(timeout=10)
        report['parent_exit_cleanup'] = process.returncode == 0
        assert report['parent_exit_cleanup']
        report['clean_path'] = True
        report['unicode_working_directory'] = True
    finally:
        if process.poll() is None:
            process.kill()
            process.wait()
(out / 'frozen-backend-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report, ensure_ascii=True))
