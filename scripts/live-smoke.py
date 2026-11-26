"""Explicit integration test. Makes one design, one image and one edit request (billable)."""
import os
import sys
import json
import base64
from pathlib import Path
from dotenv import dotenv_values

root = Path(__file__).resolve().parents[1]
os.environ['TIANDA_DESKTOP_TOKEN'] = 'integration-test'
os.environ['OPENAI_API_KEY'] = dotenv_values(root / 'backend/.env').get('OPENAI_API_KEY', '')
sys.path.insert(0, str(root / 'backend'))
import main

out = root / 'test-results'
out.mkdir(exist_ok=True)
report = {}
try:
    request = main.DesignRequest(customerName='', phoneNumber='', communityName='', roomType='Bedroom', roomSize='4.0m × 3.5m', roomShape='Rectangle', doorPosition='Bottom right', windowPosition='Top wall', customerDescription='现代简洁卧室，一张双人床，一个衣柜，窗边书桌。保留右下角入口和上侧窗户，保证主要通道畅通。', floorplan_style='high_end_3d')
    result = main.full_generate(request)
    report['design'] = {'ok': not result.used_mock, 'brief': result.design_brief_zh}
    print('LIVE: design complete', flush=True)
    generated = main.generate_image(main.ImageGenerationRequest(floorplan_prompt=result.floorplan_prompt, floorplan_style='high_end_3d', room_type='Bedroom', room_size=request.roomSize))
    if not generated.image_base64:
        raise RuntimeError(generated.debug_error)
    (out / 'live-generated.png').write_bytes(base64.b64decode(generated.image_base64))
    report['image'] = {'ok': True, 'model': main.IMAGE_MODEL, 'quality': main.IMAGE_QUALITY}
    print('LIVE: image complete', flush=True)
    edited = main.generate_style_variation(main.StyleVariationRequest(reference_image_base64=generated.image_base64, reference_image_mime_type='image/png', target_style='simple_layout', original_floorplan_prompt=result.floorplan_prompt, room_type='Bedroom', room_size=request.roomSize, room_shape='Rectangle', door_position='Bottom right', window_position='Top wall'))
    if not edited.image_base64:
        raise RuntimeError(edited.debug_error)
    (out / 'live-style.png').write_bytes(base64.b64decode(edited.image_base64))
    report['edit'] = {'ok': True}
    print('LIVE: style edit complete', flush=True)
except Exception as error:
    report['error'] = main.public_error(error) if not isinstance(error, RuntimeError) else str(error)
    print('LIVE: failed:', report['error'], flush=True)
finally:
    (out / 'live-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
if 'error' in report:
    sys.exit(1)
