"""Billable V3 integration: one multi-region edit, one cool-tone edit, one room perspective."""
import os
import sys
import json
import uuid
import base64
from pathlib import Path
from io import BytesIO
from dotenv import dotenv_values
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image, ImageChops

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root/'backend'))
from runtime import make_client
from studio import create_studio_router, selection_mask, Region

key = dotenv_values(root/'backend/.env').get('OPENAI_API_KEY')
if not key: raise RuntimeError('No development API key configured')
provider = make_client(key)
folder = root/'test-results/v3-live'
folder.mkdir(parents=True, exist_ok=True)
app = FastAPI()
app.include_router(create_studio_router(lambda: (provider, 'high'), folder/'studio'))
client = TestClient(app)
report_file = folder/'report.json'
report = json.loads(report_file.read_text(encoding='utf-8')) if report_file.exists() else {}
if 'project_id' not in report:
    response = client.post('/studio/projects',json={'title':'V3 真实接口验收','image_base64':base64.b64encode((root/'test-results/live-generated.png').read_bytes()).decode()})
    response.raise_for_status(); report.update(response.json())
    report_file.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
parent = report['version_id']
operations = [
    ('local', {'mode':'local','regions':[{'x':.19,'y':.28,'w':.34,'h':.47,'note':'床上的被子改成淡蓝色，保留床的位置和形状'},{'x':.72,'y':.12,'w':.09,'h':.58,'note':'衣柜的柜门改为哑光白色，保留柜体位置'}], 'instruction':'只改上述两处，其他区域保留。'}),
    ('tone', {'mode':'tone','tone':'cool','style':'keep','instruction':'使用清爽中性偏冷日光，去掉偏橙的色温，保留所有家具和房间布局。'}),
    ('room', {'mode':'room','regions':[{'x':.15,'y':.03,'w':.70,'h':.91}], 'viewpoint':'entry','instruction':'从入口处平视展示这个卧室，保留床、窗边书桌和右侧衣柜，形成完整的室内效果图。'})
]
for name, payload in operations:
    if report.get(name,{}).get('ok'):
        parent = report[name]['version_id']; continue
    identity = str(uuid.uuid5(uuid.UUID(report['project_id']), name))
    print('LIVE V3:',name,'starting',flush=True)
    response = client.post('/studio/versions/'+parent+'/edit',json={'request_id':identity,**payload})
    if response.status_code != 200:
        report[name]={'ok':False,'status':response.status_code,'detail':response.json()}
        report_file.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print('LIVE V3 failed:',response.status_code,flush=True);sys.exit(1)
    version=response.json()['version_id'];data=client.get('/studio/versions/'+version).json()
    raw=base64.b64decode(data['image_base64']);(folder/(name+'.png')).write_bytes(raw)
    report[name]={'ok':True,'version_id':version,'parent_id':parent}
    if name=='local':
        original=Image.open(root/'test-results/live-generated.png').convert('RGB');result=Image.open(BytesIO(raw)).convert('RGB')
        mask=selection_mask(original.size,[Region(**r) for r in payload['regions']])
        difference=ImageChops.difference(original,result)
        report[name]['outside_unchanged']=Image.composite(difference,Image.new('RGB',result.size),ImageChops.invert(mask)).getbbox() is None
    report_file.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    parent=version;print('LIVE V3:',name,'complete',flush=True)
