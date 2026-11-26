import base64
import json
import sys
import tempfile
import unittest
import uuid
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, ImageChops
from studio import create_studio_router, png_bytes, selection_mask, Region


def encoded(image):
    return base64.b64encode(png_bytes(image)).decode()


class StudioTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.calls = []
        self.source = Image.new('RGB', (320, 240), '#decbb7')
        self.output = Image.new('RGB', (320, 240), '#335577')
        def edit(**kwargs):
            self.calls.append(kwargs)
            return SimpleNamespace(data=[SimpleNamespace(b64_json=encoded(self.output))])
        self.provider = SimpleNamespace(images=SimpleNamespace(edit=edit))
        self.client = self.new_client()
        imported = self.client.post('/studio/projects', json={'title': '测试项目', 'image_base64': encoded(self.source)}).json()
        self.project = imported['project_id']
        self.root = imported['version_id']
        self.regions = [{'x': .1, 'y': .1, 'w': .25, 'h': .25, 'note': '修改此处'}, {'x': .65, 'y': .6, 'w': .25, 'h': .25, 'note': '修正柜子'}]

    def tearDown(self):
        self.client.close()
        self.temp.cleanup()

    def new_client(self):
        app = FastAPI()
        app.include_router(create_studio_router(lambda: (self.provider, 'high'), self.temp.name))
        return TestClient(app)

    def run_edit(self, mode='local', parent=None, **extra):
        payload = {'request_id': str(uuid.uuid4()), 'mode': mode, 'regions': self.regions, 'instruction': '只修改指定区域', **extra}
        return self.client.post(f'/studio/versions/{parent or self.root}/edit', json=payload)

    def test_multiple_regions_mask_and_unchanged_outside(self):
        response = self.run_edit()
        self.assertEqual(response.status_code, 200, response.text)
        mask = Image.open(BytesIO(self.calls[0]['mask'][1]))
        self.assertEqual(mask.mode, 'RGBA')
        self.assertEqual(mask.size, self.source.size)
        self.assertEqual(mask.getpixel((50, 40))[3], 0)
        self.assertEqual(mask.getpixel((230, 170))[3], 0)
        self.assertEqual(mask.getpixel((160, 120))[3], 255)
        data = self.client.get('/studio/versions/'+response.json()['version_id']).json()
        result = Image.open(BytesIO(base64.b64decode(data['image_base64']))).convert('RGB')
        difference = ImageChops.difference(result, self.source)
        selected = selection_mask(self.source.size, [Region(**r) for r in self.regions])
        outside = Image.composite(difference, Image.new('RGB', result.size), ImageChops.invert(selected))
        self.assertIsNone(outside.getbbox())
        self.assertNotEqual(result.getpixel((50, 40)), self.source.getpixel((50, 40)))
        self.assertIn('Region 2', self.calls[0]['prompt'])

    def test_tone_does_not_send_mask(self):
        response = self.run_edit('tone', regions=[], tone='cool', style='modern')
        self.assertEqual(response.status_code, 200)
        self.assertNotIn('mask', self.calls[0])
        self.assertIn('cool', self.calls[0]['prompt'])
        self.assertIn('Preserve the exact layout', self.calls[0]['prompt'])

    def test_room_crops_reference_and_creates_branch(self):
        response = self.run_edit('room', regions=[{'x':.1,'y':.1,'w':.6,'h':.7}], viewpoint='corner')
        self.assertEqual(response.status_code, 200, response.text)
        crop = Image.open(BytesIO(self.calls[0]['image'][1]))
        self.assertEqual(crop.size, (192, 168))
        self.assertNotIn('mask', self.calls[0])
        self.assertIn('eye-level', self.calls[0]['prompt'])
        versions = self.client.get('/studio/projects/'+self.project).json()['versions']
        self.assertEqual(versions[-1]['kind'], 'perspective')
        self.assertEqual(versions[-1]['parent_id'], self.root)
        # The old overhead remains intact, and room output supports subsequent local edits.
        root = self.client.get('/studio/versions/'+self.root).json()
        self.assertEqual(root['image_base64'], encoded(self.source))
        child = self.run_edit(parent=versions[-1]['id'])
        self.assertEqual(child.status_code, 200)
        retry_room = self.run_edit('room', parent=versions[-1]['id'], regions=[{'x':0,'y':0,'w':1,'h':1}])
        self.assertEqual(retry_room.status_code, 400)

    def test_out_of_bounds_rejected_before_billing(self):
        response = self.run_edit(regions=[{'x':.9,'y':0,'w':.5,'h':.5}])
        self.assertEqual(response.status_code, 422)
        self.assertEqual(self.calls, [])

    def test_small_room_and_empty_local_rejected(self):
        self.assertEqual(self.run_edit('room', regions=[{'x':0,'y':0,'w':.1,'h':.1}]).status_code, 400)
        self.assertEqual(self.run_edit(regions=[]).status_code, 422)
        self.assertEqual(self.calls, [])

    def test_request_replay_does_not_bill_twice(self):
        identity = str(uuid.uuid4())
        first = self.run_edit(request_id=identity)
        second = self.run_edit(request_id=identity)
        self.assertEqual(first.json(), second.json())
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(self.run_edit(parent=first.json()['version_id'], request_id=identity).status_code, 409)

    def test_draft_and_history_survive_reopening(self):
        draft = {'local_regions':self.regions,'local_note':'保留门窗','tone':'cool'}
        response = self.client.put('/studio/versions/'+self.root+'/draft',json=draft)
        self.assertEqual(response.status_code,200)
        edit = self.run_edit()
        self.client.close()
        self.client = self.new_client()
        saved = self.client.get('/studio/versions/'+self.root).json()['draft']
        self.assertEqual(saved['local_regions'],self.regions)
        self.assertEqual(saved['local_note'],'保留门窗')
        self.assertEqual(len(self.client.get('/studio/projects/'+self.project).json()['versions']),2)
        self.assertEqual(self.client.get('/studio/versions/'+edit.json()['version_id']).status_code,200)

    def test_failure_keeps_original_without_new_version(self):
        def fail(**kwargs): raise RuntimeError('private provider details')
        self.provider.images.edit = fail
        self.assertEqual(self.run_edit().status_code, 502)
        self.assertEqual(len(self.client.get('/studio/projects/'+self.project).json()['versions']),1)

    def test_missing_key_and_unknown_version(self):
        self.provider = None
        self.assertEqual(self.run_edit().status_code,503)
        self.assertEqual(self.client.get('/studio/versions/no-such-version').status_code,404)

    def test_invalid_import(self):
        self.assertEqual(self.client.post('/studio/projects',json={'image_base64':'not an image'}).status_code,400)


if __name__ == '__main__':
    unittest.main()
