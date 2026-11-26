"""Persistent, branching image edits. The UI sends regions in normalized image coordinates."""
import base64
import json
import math
import os
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageOps
from runtime import IMAGE_MODEL, image_file, public_error


class Region(BaseModel):
    x: float = Field(ge=0, lt=1, allow_inf_nan=False)
    y: float = Field(ge=0, lt=1, allow_inf_nan=False)
    w: float = Field(gt=0, le=1, allow_inf_nan=False)
    h: float = Field(gt=0, le=1, allow_inf_nan=False)
    note: str = Field(default='', max_length=600)

    @model_validator(mode='after')
    def inside_image(self):
        if self.x + self.w > 1.000001 or self.y + self.h > 1.000001:
            raise ValueError('选区必须位于图片内')
        return self


class ImportProject(BaseModel):
    title: str = Field(default='未命名方案', max_length=100)
    image_base64: str = Field(max_length=14_000_000)
    image_mime_type: Literal['image/png', 'image/jpeg', 'image/webp'] = 'image/png'
    context: str = Field(default='', max_length=12000)


class Operation(BaseModel):
    request_id: uuid.UUID
    mode: Literal['local', 'tone', 'room']
    instruction: str = Field(default='', max_length=2500)
    regions: list[Region] = Field(default_factory=list, max_length=12)
    tone: Literal['keep', 'warm', 'cool', 'neutral'] = 'keep'
    style: Literal['keep', 'modern', 'cream', 'chinese', 'industrial', 'simple_layout', 'high_end_3d', 'cad_like'] = 'keep'
    viewpoint: Literal['entry', 'window', 'corner'] = 'entry'

    @model_validator(mode='after')
    def valid_action(self):
        if self.mode == 'local' and (not self.regions or not (self.instruction.strip() or any(r.note.strip() for r in self.regions))):
            raise ValueError('请框选需要修正的区域并填写修改说明')
        if self.mode == 'room' and len(self.regions) != 1:
            raise ValueError('请框选一个完整房间')
        if self.mode == 'tone' and self.style == self.tone == 'keep' and not self.instruction.strip():
            raise ValueError('请选择色调、风格或填写修改说明')
        return self


class Draft(BaseModel):
    local_regions: list[Region] = Field(default_factory=list, max_length=12)
    room_regions: list[Region] = Field(default_factory=list, max_length=1)
    local_note: str = Field(default='', max_length=2500)
    tone_note: str = Field(default='', max_length=2500)
    room_note: str = Field(default='', max_length=2500)
    tone: Literal['keep', 'warm', 'cool', 'neutral'] = 'warm'
    style: Literal['keep', 'modern', 'cream', 'chinese', 'industrial', 'simple_layout', 'high_end_3d', 'cad_like'] = 'keep'
    viewpoint: Literal['entry', 'window', 'corner'] = 'entry'


def png_bytes(image):
    buf = BytesIO()
    image.save(buf, format='PNG')
    return buf.getvalue()


def load_image(encoded, mime='image/png'):
    raw = image_file(encoded, mime)[1]
    with Image.open(BytesIO(raw)) as image:
        rgba = ImageOps.exif_transpose(image).convert('RGBA')
        white = Image.new('RGBA', rgba.size, 'white')
        return Image.alpha_composite(white, rgba).convert('RGB')


def box(region, size):
    w, h = size
    result = (int(region.x*w), int(region.y*h), min(w, math.ceil((region.x+region.w)*w)), min(h, math.ceil((region.y+region.h)*h)))
    if result[2]-result[0] < 8 or result[3]-result[1] < 8:
        raise HTTPException(400, '选区太小，请放大框选范围。')
    return result


def selection_mask(size, regions):
    selected = Image.new('L', size, 0)
    draw = ImageDraw.Draw(selected)
    for region in regions:
        x0, y0, x1, y1 = box(region, size)
        draw.rectangle((x0, y0, x1-1, y1-1), fill=255)
    return selected


def build_edit(source, operation):
    """Return the image, optional RGBA mask, and operation-specific instructions."""
    common = 'Use the supplied image as the authoritative reference. Produce one polished interior design image. No text labels, annotations, selection borders or watermarks. '
    if operation.mode == 'local':
        selected = selection_mask(source.size, operation.regions)
        mask = Image.new('RGBA', source.size, (255, 255, 255, 255))
        mask.putalpha(ImageChops.invert(selected))
        notes = '\n'.join(f'Region {i+1}: x={r.x:.3f}, y={r.y:.3f}, width={r.w:.3f}, height={r.h:.3f} (normalized, origin at top left). Change: {r.note or operation.instruction}' for i, r in enumerate(operation.regions))
        prompt = common + 'LOCAL CORRECTION: Only edit the transparent mask regions. Preserve the existing viewpoint, room boundary, openings, materials, lighting and all other furniture. Make coherent repairs and match surrounding edges.\n' + notes + '\nOverall request: ' + operation.instruction
        return source, mask, prompt
    if operation.mode == 'room':
        cropped = source.crop(box(operation.regions[0], source.size))
        if min(cropped.size) < 96:
            raise HTTPException(400, '房间选区过小，请框选完整房间（至少 96 像素宽高）。')
        views = {'entry': 'from the room entrance looking inward', 'window': 'from near the window looking toward the interior', 'corner': 'from a room corner showing two adjacent walls'}
        prompt = common + f'ROOM PERSPECTIVE: The reference is a crop of ONE selected room from an overhead design. Create an eye-level architectural interior perspective {views[operation.viewpoint]}, camera height about 1.5m, realistic perspective and natural materials. This must be a human-height interior view, NOT another overhead floor plan. Preserve the selected room furnishings, materials and spatial relationships. Infer missing vertical details conservatively; do not add rooms or claim measured accuracy. Only show this room.\nUser request: ' + operation.instruction
        return cropped, None, prompt
    tones = {'keep': 'Preserve the existing color temperature.', 'warm': 'Use a warm palette and warm light, restrained cream, beige and warm wood tones.', 'cool': 'Use a cool palette and cool-neutral daylight, restrained cool gray and blue-gray tones; avoid orange casts.', 'neutral': 'Use balanced neutral daylight and accurate neutral material colors.'}
    styles = {'keep': 'Preserve the existing design style and furniture shapes.', 'modern': 'Modern minimalist style.', 'cream': 'Soft cream interior style, rounded accents and light materials.', 'chinese': 'Contemporary Chinese interior style with restrained timber and stone finishes.', 'industrial': 'Industrial interior style, metal and concrete finishes.', 'simple_layout': 'Convert to a clean flat 2D overhead layout diagram, simple complete furniture shapes, no photorealistic texture.', 'high_end_3d': 'Convert to a polished overhead 3D cutaway interior rendering.', 'cad_like': 'Convert to a precise-looking 2D CAD-style visual diagram with wall, door and furniture symbols; do not invent dimension labels.'}
    prompt = common + 'STYLE AND COLOR CHANGE: Preserve the exact layout, openings, room boundaries and major furniture positions. Do not redesign the floor plan. ' + styles[operation.style] + ' ' + tones[operation.tone] + '\nUser request: ' + operation.instruction
    return source, None, prompt


class StudioStore:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.path = self.directory / 'projects.sqlite3'
        with self.connect() as db:
            db.executescript('''
                CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, title TEXT, context TEXT, created TEXT);
                CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id), parent_id TEXT REFERENCES versions(id), kind TEXT, label TEXT, created TEXT, image BLOB, thumbnail TEXT, metadata TEXT, draft TEXT DEFAULT '{}');
                CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY, state TEXT, version_id TEXT, source_id TEXT);
                CREATE INDEX IF NOT EXISTS project_versions ON versions(project_id);
                UPDATE operations SET state='interrupted' WHERE state='running';
            ''')
            if 'source_id' not in {row['name'] for row in db.execute('PRAGMA table_info(operations)')}:
                db.execute('ALTER TABLE operations ADD COLUMN source_id TEXT')

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=15)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        try:
            with db:
                yield db
        finally:
            db.close()

    def get_version(self, identity):
        with self.connect() as db:
            row = db.execute('SELECT * FROM versions WHERE id=?', (identity,)).fetchone()
        if row is None:
            raise HTTPException(404, '图片版本不存在。')
        return row

    def add_version(self, db, project, parent, kind, label, image, metadata):
        identity = str(uuid.uuid4())
        thumb = image.copy()
        thumb.thumbnail((220, 160))
        db.execute('INSERT INTO versions(id,project_id,parent_id,kind,label,created,image,thumbnail,metadata) VALUES(?,?,?,?,?,?,?,?,?)', (identity, project, parent, kind, label, datetime.now(timezone.utc).isoformat(), png_bytes(image), base64.b64encode(png_bytes(thumb)).decode(), json.dumps(metadata, ensure_ascii=False)))
        return identity


def create_studio_router(runtime, directory=None):
    router = APIRouter(prefix='/studio')
    directory = directory or os.getenv('TIANDA_DATA_DIR') or str(Path(os.getenv('LOCALAPPDATA', str(Path.home()))) / 'TiandaDesignAssistant' / 'studio')
    store = StudioStore(directory)
    generation_lock = threading.Lock()

    @router.get('/projects')
    def projects():
        with store.connect() as db:
            rows = db.execute('SELECT p.*, count(v.id) AS version_count, max(v.created) AS updated FROM projects p LEFT JOIN versions v ON v.project_id=p.id GROUP BY p.id ORDER BY updated DESC').fetchall()
        return [dict(row) for row in rows]

    @router.post('/projects')
    def import_project(request: ImportProject):
        try:
            image = load_image(request.image_base64, request.image_mime_type)
        except Exception as exc:
            raise HTTPException(400, '图片无法读取，请选择有效的 PNG、JPEG 或 WebP 图片。') from exc
        identity = str(uuid.uuid4())
        with store.connect() as db:
            db.execute('INSERT INTO projects VALUES(?,?,?,?)', (identity, request.title.strip() or '未命名方案', request.context, datetime.now(timezone.utc).isoformat()))
            version = store.add_version(db, identity, None, 'overhead', '原始方案', image, {})
        return {'project_id': identity, 'version_id': version}

    @router.get('/projects/{project_id}')
    def project(project_id: str):
        with store.connect() as db:
            row = db.execute('SELECT * FROM projects WHERE id=?', (project_id,)).fetchone()
            if row is None:
                raise HTTPException(404, '项目不存在。')
            versions = db.execute('SELECT id,parent_id,kind,label,created,thumbnail,metadata FROM versions WHERE project_id=? ORDER BY rowid', (project_id,)).fetchall()
        return {**dict(row), 'versions': [{**dict(v), 'metadata': json.loads(v['metadata'])} for v in versions]}

    @router.get('/versions/{version_id}')
    def version(version_id: str):
        row = store.get_version(version_id)
        return {'id': row['id'], 'image_base64': base64.b64encode(row['image']).decode(), 'draft': json.loads(row['draft'])}

    @router.put('/versions/{version_id}/draft')
    def draft(version_id: str, request: Draft):
        store.get_version(version_id)
        with store.connect() as db:
            db.execute('UPDATE versions SET draft=? WHERE id=?', (request.model_dump_json(), version_id))
        return {'ok': True}

    @router.post('/versions/{version_id}/edit')
    def edit(version_id: str, request: Operation):
        parent = store.get_version(version_id)
        if request.mode == 'room' and parent['kind'] == 'perspective':
            raise HTTPException(400, '请回到俯瞰版本选择房间。透视效果图可继续局部修正或调整色调。')
        if parent['kind'] == 'perspective' and request.style in {'simple_layout', 'cad_like', 'high_end_3d'} and request.mode == 'tone':
            raise HTTPException(400, '透视效果图请使用装修风格选项，平面表达转换需回到俯瞰版本。')
        client, quality = runtime()
        if not client:
            raise HTTPException(503, '请先在软件设置中配置 API 密钥。')
        with Image.open(BytesIO(parent['image'])) as original:
            source = original.convert('RGB')
        reference, mask, prompt = build_edit(source, request)
        if not generation_lock.acquire(blocking=False):
            raise HTTPException(409, '已有图片正在生成，请稍后刷新版本记录。')
        request_id = str(request.request_id)
        claimed = False
        try:
            with store.connect() as db:
                previous = db.execute('SELECT * FROM operations WHERE id=?', (request_id,)).fetchone()
                if previous:
                    if previous['source_id'] != version_id:
                        raise HTTPException(409, '请求编号已用于另一个图片版本。')
                    if previous['state'] == 'done':
                        return {'version_id': previous['version_id'], 'project_id': parent['project_id']}
                    raise HTTPException(409, '该请求已经提交。请刷新版本记录，确认结果后再决定是否重新生成。')
                db.execute('INSERT INTO operations(id,state,version_id,source_id) VALUES(?,?,?,?)', (request_id, 'running', None, version_id))
                claimed = True
            options = dict(model=IMAGE_MODEL, image=('reference.png', png_bytes(reference), 'image/png'), prompt=prompt, quality=quality, size='1536x1024' if request.mode == 'room' else 'auto', output_format='png', n=1)
            if mask is not None:
                options['mask'] = ('mask.png', png_bytes(mask), 'image/png')
            response = client.images.edit(**options)
            if not response.data or not response.data[0].b64_json:
                raise HTTPException(502, '模型未返回图片，原版本已保留。')
            result = load_image(response.data[0].b64_json)
            if request.mode == 'local':
                result = result.resize(source.size, Image.Resampling.LANCZOS)
                selected = selection_mask(source.size, request.regions)
                blend = ImageChops.multiply(selected, selected.filter(ImageFilter.GaussianBlur(2)))
                # Masking alone is probabilistic. Compositing strictly preserves unselected pixels.
                result = Image.composite(result, source, blend)
            kind = 'perspective' if request.mode == 'room' else parent['kind']
            label = {'local': '局部修正', 'tone': '风格与色调', 'room': '房间 3D 效果图'}[request.mode]
            with store.connect() as db:
                identity = store.add_version(db, parent['project_id'], version_id, kind, label, result, request.model_dump(mode='json'))
                db.execute('UPDATE operations SET state=?,version_id=? WHERE id=?', ('done', identity, request_id))
            return {'project_id': parent['project_id'], 'version_id': identity}
        except HTTPException:
            if claimed:
                with store.connect() as db:
                    db.execute("UPDATE operations SET state='failed' WHERE id=?", (request_id,))
            raise
        except Exception as exc:
            if claimed:
                with store.connect() as db:
                    db.execute("UPDATE operations SET state='failed' WHERE id=?", (request_id,))
            raise HTTPException(502, public_error(exc)) from exc
        finally:
            generation_lock.release()

    return router
