import os
import sys
import json
import base64
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from types import SimpleNamespace

os.environ['TIANDA_DESKTOP_TOKEN'] = 'test-session'
os.environ['OPENAI_API_KEY'] = ''
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import httpx
from openai import OpenAI
from PIL import Image
from fastapi.testclient import TestClient
import main
from runtime import IMAGE_MODEL, image_file

def png():
    output = BytesIO()
    Image.new('RGB', (32, 32), 'white').save(output, format='PNG')
    return base64.b64encode(output.getvalue()).decode()

class ReleaseTests(unittest.TestCase):
    def setUp(self):
        main.OPENAI_CLIENT = None
        main.IMAGE_QUALITY = 'high'
        self.client = TestClient(main.app, headers={'X-Tianda-Token': 'test-session'})
        self.image = {'floorplan_prompt': 'A bedroom', 'floorplan_style': 'high_end_3d', 'room_type': 'Bedroom', 'room_size': '4m × 5m'}
        self.design = {'customerName': '', 'phoneNumber': '', 'communityName': '', 'roomType': 'Bedroom', 'roomSize': '4m × 5m', 'roomShape': 'Rectangle', 'doorPosition': 'Bottom right', 'windowPosition': 'Top wall', 'customerDescription': '书桌与床', 'floorplan_style': 'high_end_3d'}

    def test_local_service_requires_session_token(self):
        self.assertEqual(TestClient(main.app).get('/health').status_code, 403)
        self.assertEqual(TestClient(main.app).post('/desktop-config', json={'api_key': 'secret'}).status_code, 403)

    def test_health_never_returns_key(self):
        value = self.client.get('/health').json()
        self.assertFalse(value['configured'])
        self.assertEqual(value['image_model'], IMAGE_MODEL)
        self.assertNotIn('api_key', value)

    def test_missing_key_does_not_generate_fake_design(self):
        response = self.client.post('/full-generate', json=self.design)
        self.assertEqual(response.status_code, 502)
        self.assertIn('密钥', response.json()['detail'])
        self.assertNotIn('design_brief_zh', response.json())

    def test_image_missing_key_is_explicit(self):
        response = self.client.post('/generate-image', json=self.image).json()
        self.assertIsNone(response['image_base64'])
        self.assertIn('密钥', response['debug_error'])

    def test_quality_validation(self):
        self.assertEqual(self.client.post('/desktop-config', json={'api_key': 'fake-key', 'quality': 'invalid'}).status_code, 400)

    def test_image_request_model_quality_and_png(self):
        calls = []
        def handler(request):
            calls.append(json.loads(request.content))
            return httpx.Response(200, json={'created': 0, 'data': [{'b64_json': png()}]})
        main.OPENAI_CLIENT = OpenAI(api_key='test-only', http_client=httpx.Client(transport=httpx.MockTransport(handler)), max_retries=0)
        response = self.client.post('/generate-image', json=self.image).json()
        self.assertFalse(response['used_mock'])
        self.assertEqual(calls[0]['model'], IMAGE_MODEL)
        self.assertEqual(calls[0]['quality'], 'high')
        self.assertEqual(calls[0]['output_format'], 'png')
        self.assertEqual(len(calls), 1)

    def test_provider_auth_error_is_safe(self):
        def handler(request):
            return httpx.Response(401, json={'error': {'message': 'private-provider-secret', 'type': 'invalid_request_error'}})
        main.OPENAI_CLIENT = OpenAI(api_key='test-only', http_client=httpx.Client(transport=httpx.MockTransport(handler)), max_retries=0)
        response = self.client.post('/generate-image', json=self.image).json()
        self.assertIn('密钥无效', response['debug_error'])
        self.assertNotIn('private-provider-secret', json.dumps(response))

    def test_reference_image_reaches_edit_api(self):
        captured = {}
        def edit(**kwargs):
            captured.update(kwargs)
            return SimpleNamespace(data=[SimpleNamespace(b64_json=png())])
        main.OPENAI_CLIENT = SimpleNamespace(images=SimpleNamespace(edit=edit))
        response = self.client.post('/generate-image', json={**self.image, 'reference_image_base64': png(), 'reference_image_mime_type': 'image/png'}).json()
        self.assertFalse(response['used_mock'])
        self.assertEqual(captured['image'][2], 'image/png')
        self.assertEqual(captured['model'], IMAGE_MODEL)

    def test_style_edit_preserves_reference_bytes(self):
        captured = {}
        def edit(**kwargs):
            captured.update(kwargs)
            return SimpleNamespace(data=[SimpleNamespace(b64_json=png())])
        main.OPENAI_CLIENT = SimpleNamespace(images=SimpleNamespace(edit=edit))
        response = self.client.post('/generate-style-variation', json={'reference_image_base64': png(), 'reference_image_mime_type': 'image/png', 'target_style': 'high_end_3d', 'original_floorplan_prompt': 'Preserve this bedroom layout'}).json()
        self.assertFalse(response['used_mock'])
        self.assertEqual(captured['quality'], 'high')

    def test_invalid_reference_is_rejected(self):
        with self.assertRaises(Exception):
            image_file('not-a-valid-image', 'image/png')

    def test_empty_input_is_rejected(self):
        self.design['customerDescription'] = ''
        self.assertEqual(self.client.post('/full-generate', json=self.design).status_code, 400)

    def test_image_analysis_failure_stops_design(self):
        main.OPENAI_CLIENT = SimpleNamespace()
        self.design.update(uploaded_image_base64=png(), uploaded_image_mime_type='image/png')
        with patch.object(main, 'analyze_uploaded_image', side_effect=main.HTTPException(502, '图像分析失败')):
            response = self.client.post('/full-generate', json=self.design)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()['detail'], '图像分析失败')

if __name__ == '__main__':
    unittest.main()
