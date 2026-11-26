"""Runtime configuration and safe public errors for the desktop release."""
import os
import base64
from io import BytesIO
from PIL import Image
from openai import OpenAI
from fastapi import HTTPException

IMAGE_MODEL = 'gpt-image-2.5-sunburst'
QUALITIES = {'low', 'medium', 'high'}

def make_client(key):
    # Never retry billable requests automatically.
    return OpenAI(api_key=key, timeout=240.0, max_retries=0) if key else None

def public_error(exc):
    name = type(exc).__name__
    if isinstance(exc, HTTPException):
        return str(exc.detail)
    return {
        'AuthenticationError': 'API 密钥无效，请在软件设置中重新填写。',
        'PermissionDeniedError': '账号没有模型访问权限，请检查组织验证和权限。',
        'NotFoundError': '账号无法访问指定模型，请检查模型权限。',
        'RateLimitError': '额度不足或请求过于频繁，请检查 API 账户后重试。',
        'APITimeoutError': '生成超时，服务端可能仍在处理；请先检查用量，再决定是否重试。',
        'APIConnectionError': '无法连接模型服务，请检查网络连接。',
        'BadRequestError': '模型拒绝了请求，请检查图片和描述内容。',
    }.get(name, '生成失败，未返回有效结果。请检查输入后重试。')

def image_file(encoded, mime):
    if mime not in {'image/png', 'image/jpeg', 'image/webp'}:
        raise ValueError('Unsupported image format')
    if len(encoded) > 14_000_000:
        raise ValueError('Image too large')
    raw = base64.b64decode(encoded, validate=True)
    with Image.open(BytesIO(raw)) as img:
        if img.width * img.height > 25_000_000:
            raise ValueError('Image dimensions too large')
        img.verify()
    extension = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp'}[mime]
    return (f'reference.{extension}', raw, mime)
