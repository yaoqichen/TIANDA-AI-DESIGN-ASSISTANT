import os
import json
import re
import base64
import tempfile
from dotenv import load_dotenv
from openai import OpenAI
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from runtime import IMAGE_MODEL, QUALITIES, make_client, public_error, image_file
import secrets
from fastapi import HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List

# Load environment variables from .env
if not os.getenv('TIANDA_DESKTOP_TOKEN'):
    load_dotenv()

# Initialize FastAPI app
app = FastAPI(
    title="Tianda AI Design Assistant Backend",
    description="Backend API for AI-powered interior design layout generation",
    version="0.3.0", docs_url=None, redoc_url=None
)

# Configure CORS for local frontend development origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://localhost:3001",
        "http://localhost:3002",
        "http://localhost:3003",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
        "http://127.0.0.1:3002",
        "http://127.0.0.1:3003",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize OpenAI client (if API key is available)
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
OPENAI_CLIENT = None
if OPENAI_API_KEY:
    OPENAI_CLIENT = make_client(OPENAI_API_KEY)



IMAGE_QUALITY = os.getenv('TIANDA_IMAGE_QUALITY', 'high')
DESKTOP_TOKEN = os.getenv('TIANDA_DESKTOP_TOKEN', '')

@app.middleware('http')
async def desktop_access(request: Request, call_next):
    protected = request.url.path.startswith('/studio/') or request.url.path in {'/health', '/full-generate', '/generate-image', '/generate-style-variation', '/desktop-config', '/check-connection'}
    if DESKTOP_TOKEN and protected and not secrets.compare_digest(request.headers.get('X-Tianda-Token', ''), DESKTOP_TOKEN):
        return JSONResponse({'detail': '无权访问本地服务。'}, status_code=403)
    if request.method == 'POST':
        try:
            length = int(request.headers.get('content-length', '0') or '0')
        except ValueError:
            return JSONResponse({'detail': '请求长度无效。'}, status_code=400)
        if length > 16_000_000:
            return JSONResponse({'detail': '上传内容过大。'}, status_code=413)
    response = await call_next(request)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    return response

class DesktopConfig(BaseModel):
    api_key: str
    quality: str = 'high'

@app.post('/desktop-config')
def desktop_config(config: DesktopConfig):
    global OPENAI_CLIENT, IMAGE_QUALITY
    if not DESKTOP_TOKEN:
        raise HTTPException(403, '仅桌面版支持此设置。')
    if config.quality not in QUALITIES:
        raise HTTPException(400, '不支持的图片质量。')
    OPENAI_CLIENT = make_client(config.api_key.strip())
    IMAGE_QUALITY = config.quality
    return {'ok': True}

@app.post('/check-connection')
def check_connection():
    if not OPENAI_CLIENT:
        raise HTTPException(400, '请先配置 API 密钥。')
    try:
        OPENAI_CLIENT.with_options(timeout=20).models.retrieve(IMAGE_MODEL)
        return {'ok': True, 'message': '连接成功，模型可见。实际出图还取决于额度与生成权限。'}
    except Exception as exc:
        raise HTTPException(502, public_error(exc)) from exc


IMAGE_ONLY_FALLBACK_DESCRIPTION = "客户未填写文字描述，请根据上传的户型图 / CAD截图 / 草图进行空间理解和布局建议。"
IMAGE_ONLY_BRIEF_NOTE = "本方案主要根据上传的参考图进行初步分析。"
UNCLEAR_IMAGE_WARNING = "上传图像部分细节不清晰，门窗位置和尺寸需人工复核。"

# Request model matching frontend form state
class DesignRequest(BaseModel):
    customerName: str
    phoneNumber: str
    communityName: str
    roomType: str
    roomSize: str
    roomShape: str
    doorPosition: str
    windowPosition: str
    customerDescription: Optional[str] = ""
    floorplan_style: str
    uploaded_image_base64: Optional[str] = None
    uploaded_image_mime_type: Optional[str] = None
    image_reference_mode: Optional[str] = None
    detail_options: Optional[List[str]] = None


# CAD Layout models
class CadLayoutItem(BaseModel):
    type: str  # bed, wardrobe, desk, sofa, tv, bathtub, shower, toilet, vanity, display_cabinet, tea_area, chair, table, etc.
    label: str
    x: float  # 0-100
    y: float  # 0-100
    w: float  # 0-100
    h: float  # 0-100
    rotation: int = 0  # 0, 90, 180, 270
    against_wall: bool = False


class CadRoom(BaseModel):
    shape: str  # rectangle, L, square
    width_m: Optional[float] = None
    length_m: Optional[float] = None
    door_position: Optional[str] = None
    window_position: Optional[str] = None


class CadCirculation(BaseModel):
    from_point: str
    to_point: str
    path: List[List[float]]


class CadLayoutData(BaseModel):
    room: CadRoom
    items: Optional[List[CadLayoutItem]] = None
    circulation: Optional[List[CadCirculation]] = None


# Response model
class DesignResponse(BaseModel):
    extracted_keywords: List[str]
    design_brief_zh: str
    layout_rules: str
    floorplan_prompt: str
    image_base64: Optional[str] = None
    image_mime_type: Optional[str] = None
    used_mock: bool = True
    debug_mode: str = "mock"  # "openai" or "mock"
    debug_error: Optional[str] = None  # Error message if any
    image_prompt_used: Optional[str] = None  # Final enhanced image prompt sent to model
    image_reference_used: bool = False
    image_reference_summary_zh: Optional[str] = None
    input_basis_zh: str = "文字描述"
    # Indicates whether the backend currently supports reference-image style variation
    style_variation_available: bool = False
    # CAD layout data for deterministic SVG rendering
    cad_layout_json: Optional[CadLayoutData] = None


def resolve_input_mode(request: DesignRequest) -> str:
    has_text = bool((request.customerDescription or "").strip())
    has_image = bool(request.uploaded_image_base64)
    if has_text and has_image:
        return "text_and_image"
    if has_text:
        return "text_only"
    if has_image:
        return "image_only"
    return "none"


def input_basis_label(input_mode: str) -> str:
    mapping = {
        "text_only": "文字描述",
        "image_only": "上传参考图",
        "text_and_image": "文字描述 + 上传参考图",
    }
    return mapping.get(input_mode, "文字描述")


def normalize_customer_description(request: DesignRequest) -> str:
    raw_description = (request.customerDescription or "").strip()
    mode = resolve_input_mode(request)
    if raw_description:
        return raw_description
    if mode == "image_only":
        return IMAGE_ONLY_FALLBACK_DESCRIPTION
    return ""


def image_analysis_looks_unclear(image_analysis: Optional[dict]) -> bool:
    if not image_analysis:
        return False
    text_blob = " ".join([
        str(image_analysis.get("layout_analysis", "")),
        str(image_analysis.get("summary_zh", "")),
        str(image_analysis.get("clarity", "")),
    ]).lower()
    unclear_hints = [
        "不清晰",
        "模糊",
        "无法",
        "看不清",
        "unclear",
        "blurry",
        "low resolution",
        "cannot",
        "not clear",
    ]
    return any(hint in text_blob for hint in unclear_hints)


def append_image_only_brief_note(design_brief: str, input_mode: str) -> str:
    if input_mode != "image_only":
        return design_brief
    if IMAGE_ONLY_BRIEF_NOTE in design_brief:
        return design_brief
    if not design_brief.strip():
        return IMAGE_ONLY_BRIEF_NOTE
    return f"{design_brief.rstrip()}\n\n{IMAGE_ONLY_BRIEF_NOTE}"


def ensure_unclear_image_warning(layout_rules: str, should_warn: bool) -> str:
    if not should_warn:
        return layout_rules
    if UNCLEAR_IMAGE_WARNING in layout_rules:
        return layout_rules
    if not layout_rules.strip():
        return UNCLEAR_IMAGE_WARNING
    return f"{layout_rules.rstrip()}\n{UNCLEAR_IMAGE_WARNING}"


def extract_json_object(text: str) -> dict:
    """Extract a JSON object from model output."""
    stripped = text.strip()
    if stripped.startswith("```"):
        stripped = re.sub(r"^```(?:json)?\s*", "", stripped)
        stripped = re.sub(r"\s*```$", "", stripped)

    try:
        return json.loads(stripped)
    except json.JSONDecodeError:
        start_index = stripped.find("{")
        end_index = stripped.rfind("}")
        if start_index != -1 and end_index != -1 and end_index > start_index:
            return json.loads(stripped[start_index : end_index + 1])
        raise


def normalize_layout_rules(layout_rules_value: object) -> str:
    if isinstance(layout_rules_value, list):
        return "\n".join([f"{index + 1}. {rule}" for index, rule in enumerate(layout_rules_value)])
    if isinstance(layout_rules_value, str):
        return layout_rules_value
    return ""


def truncate_prompt(text: str, max_chars: int = 12000) -> str:
    if not text:
        return ""
    return text[:max_chars]


def detect_room_constraints(room_shape: str, room_type: str, door_position: str, window_position: str) -> str:
    """
    Generate spatial compliance rules based on room shape, type, and positions.
    Ensures that generated layouts follow actual room geometry and placements.
    """
    constraints = []
    
    # Room shape constraints
    if "L-shaped" in room_shape or "L-shape" in room_shape:
        constraints.append("The room must clearly show an L-shaped floor boundary with two distinct perpendicular sections, not a simple rectangle.")
    elif "Rectangle" in room_shape:
        constraints.append("The room must show a rectangular floor boundary with consistent proportions.")
    elif "Square" in room_shape:
        constraints.append("The room must show a square floor boundary with equal dimensions.")
    elif "With balcony" in room_shape or "balcony" in room_shape:
        constraints.append("The room must clearly show a main room section with an attached balcony or extension.")
    
    # Room type constraints - enforce single room for non-apartment requests
    if room_type.lower() in ["bedroom", "children's room", "study", "living room", "living_room"]:
        constraints.append(f"Generate a single {room_type.lower()} only. Do not include other rooms or full apartment layouts unless explicitly requested.")
        constraints.append("Do not add bedrooms if this is a living room/hall request. Do not add living room furniture if this is a bedroom request.")
    
    # Door position constraints
    if door_position and door_position.lower() != "unsure":
        door_map = {
            "bottom left": "bottom-left corner",
            "bottom right": "bottom-right corner",
            "top left": "top-left corner",
            "top right": "top-right corner",
            "left": "left wall",
            "right": "right wall",
            "top": "top wall",
            "bottom": "bottom wall"
        }
        door_desc = door_map.get(door_position.lower(), door_position)
        constraints.append(f"Door must be positioned at the {door_desc}. Do not move the door to other locations.")
    
    # Window position constraints
    if window_position and window_position.lower() != "unsure":
        if "floor-to-ceiling" in window_position.lower():
            constraints.append("Show a large floor-to-ceiling window. Do not replace it with small windows or none.")
        else:
            window_map = {
                "top wall": "top wall",
                "bottom wall": "bottom wall",
                "left wall": "left wall",
                "right wall": "right wall"
            }
            window_desc = window_map.get(window_position.lower(), window_position)
            constraints.append(f"Window must be positioned on the {window_desc}. Do not move the window to other walls.")
    
    return " ".join(constraints)


def detect_special_objects(customer_description: str) -> str:
    """
    Detect special objects from customer description and generate specific instructions.
    Handles life-size figures, anime collectibles, etc.
    """
    special_rules = []
    description_lower = customer_description.lower() if customer_description else ""
    
    # Life-size figure detection (等身手办, life-size figure, human-height display figure, 大型手办)
    if any(keyword in description_lower for keyword in ["life-size", "等身手办", "等身", "大型手办", "human-height", "human height", "display figure"]):
        # Count how many life-size figures are mentioned
        count = 2  # Default to 2
        if "one" in description_lower or "一个" in description_lower or "単一" in description_lower:
            count = 1
        special_rules.append(f"Include {count} clearly visible life-size anime display figures, approximately human height (170-180cm tall), placed as focal display objects near the display wall or TV wall. Figures must be upright, complete, and not just small figurines or toys. Position them prominently so they are clearly recognizable as life-size collectibles. Do not block the main circulation paths with these figures.")
    
    # Anime collection/display cabinet detection (二次元, 手办, 盲盒, 亚克力立牌)
    if any(keyword in description_lower for keyword in ["anime", "二次元", "手办", "盲盒", "acrylic", "亚克力立牌", "collectible", "display cabinet", "display shelf"]):
        if not any(keyword in description_lower for keyword in ["childish", "kid", "儿童", "卡通"]):
            special_rules.append("Create a premium anime collection display wall with glass display cabinets, warm ambient lighting, organized shelves showing visible collectible figures, and refined aesthetic. The display should feel like a mature collector's lounge, not a messy toy room or arcade.")
    
    # Style balance for anime but mature
    if any(keyword in description_lower for keyword in ["anime", "二次元", "动漫"]):
        if not any(keyword in description_lower for keyword in ["cute", "kawaii", "childish", "可爱", "儿童"]):
            special_rules.append("Keep the anime aesthetic mature and premium, not childish, not arcade-like, not messy, not overly colourful. Focus on refined display and subtle anime themes.")
    
    return " ".join(special_rules)


def detect_circulation_rules(room_type: str, customer_description: str) -> str:
    """
    Generate circulation and functional zoning rules based on room type.
    Ensures clear pathways and logical furniture arrangement.
    Also detects and handles mismatches between room type and customer description.
    """
    circulation_rules = []
    room_type_lower = room_type.lower() if room_type else ""
    description_lower = customer_description.lower() if customer_description else ""
    
    # Check for room type hints in customer description
    living_room_keywords = ["客厅", "大厅", "living room", "hall", "living-room", "lving room"]
    is_living_room_mentioned = any(keyword in description_lower for keyword in living_room_keywords)
    
    # If selected room_type is living room, use living room rules
    if room_type_lower in ["living room", "living_room", "hall", "客厅"]:
        circulation_rules.append("Create a clear walking path from the entrance to the sofa area, TV wall, display cabinet, and window reading corner. Do not block the entrance with furniture or display figures.")
        circulation_rules.append("Include sofa facing TV wall, TV media wall, coffee table, and optional display cabinet. Arrange functional zones clearly.")
        if "reading" in description_lower or "corner" in description_lower or "阅读" in description_lower:
            circulation_rules.append("Include a window reading corner with comfortable seating, separate from the main TV viewing area.")
    # If selected room_type is NOT living room but description mentions living room, use selected room_type but add debug note
    elif is_living_room_mentioned and room_type_lower not in ["living room", "living_room", "hall", "客厅"]:
        # Prefer explicit selected room_type, ignoring living room hints in description
        circulation_rules.append(f"Design rules are based on selected room type '{room_type_lower}', not the living room/hall mentioned in customer description.")
    
    # General circulation rules
    circulation_rules.append("Provide clear, open circulation paths. Do not overcrowd furniture.")
    
    return " ".join(circulation_rules)


def build_enhanced_image_prompt(
    base_prompt: str,
    room_shape: str,
    room_type: str,
    door_position: str,
    window_position: str,
    customer_description: str,
    floorplan_style: str
) -> str:
    """
    Build an enhanced image prompt with stronger spatial compliance and object handling rules.
    Combines base prompt with room-specific, object-specific, and circulation rules.
    """
    enhanced_parts = [base_prompt]
    
    # Add spatial compliance rules
    spatial_rules = detect_room_constraints(room_shape, room_type, door_position, window_position)
    if spatial_rules:
        enhanced_parts.append(f"SPATIAL REQUIREMENTS: {spatial_rules}")
    
    # Add special object handling rules
    special_rules = detect_special_objects(customer_description)
    if special_rules:
        enhanced_parts.append(f"SPECIAL OBJECTS: {special_rules}")
    
    # Add circulation rules
    circulation_rules = detect_circulation_rules(room_type, customer_description)
    if circulation_rules:
        enhanced_parts.append(f"CIRCULATION & ZONING: {circulation_rules}")
    
    return "\n".join(enhanced_parts)


def analyze_uploaded_image(image_base64: str, image_mime_type: str, customer_description: str) -> dict:
    """
    Analyze uploaded CAD/floor plan image using multimodal OpenAI API.
    Extracts spatial structure, constraints, and returns analysis in Chinese.
    
    Returns:
    {
        "layout_analysis": str,  # Analysis in Chinese
        "extracted_structure": str,  # Extracted structure info
        "constraints": str,  # Spatial constraints found
        "summary_zh": str  # Chinese summary for display
    }
    """
    try:
        if not OPENAI_CLIENT:
            return {
                "layout_analysis": "",
                "extracted_structure": "",
                "constraints": "",
                "summary_zh": "未能连接 OpenAI 模型进行图像分析"
            }
        
        image_file(image_base64, image_mime_type)
        # Prepare image for OpenAI API
        image_url = f"data:{image_mime_type};base64,{image_base64}"
        
        analysis_prompt = """分析这个上传的户型图/CAD截图/量房草图，请提供以下信息（全部用中文）：

1. 房间类型识别：这是什么类型的房间，房间边界是什么形状？
2. 结构分析：识别出的门、窗、墙、阳台或其他主要结构特征在什么位置？
3. 约束条件：有什么空间约束需要遵守？
4. 现有家具：如果有的话，描述现有家具的布置。
5. 建议：基于这个原图，什么样的优化方式最合适？
    6. 图像清晰度评估：如果关键细节不清晰，请明确指出并说明需要人工复核哪些信息。

请用简洁的中文总结你的分析。"""

        response = OPENAI_CLIENT.chat.completions.create(
            model="gpt-4o-mini",
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "image_url",
                            "image_url": {"url": image_url}
                        },
                        {
                            "type": "text",
                            "text": analysis_prompt
                        }
                    ]
                }
            ],
            temperature=0.7,
            max_tokens=1000
        )
        
        analysis_text = response.choices[0].message.content
        if not analysis_text:
            raise ValueError('Empty image analysis')
        
        # Parse the analysis
        return {
            "layout_analysis": analysis_text,
            "extracted_structure": "已从上传图片中提取结构信息",
            "constraints": "根据原图判断空间约束",
            "summary_zh": f"已分析上传的户型图。{analysis_text[:200]}...",
            "clarity": "需人工复核" if image_analysis_looks_unclear({"layout_analysis": analysis_text}) else "较清晰"
        }
    
    except Exception as e:
        raise HTTPException(status_code=502, detail=public_error(e)) from e



def build_image_prompt_by_style(
    base_prompt: str,
    floorplan_style: str,
    room_type: str,
    customer_description: str,
    image_analysis: Optional[dict] = None
) -> str:
    """
    Build style-specific image prompts with distinct visual characteristics.
    Replaces generic wrapper with style-specific instructions.
    
    Three distinct styles:
    1. simple_layout: Clean, flat, vector-like schematic layout
    2. high_end_3d: Premium 3D render with luxury materials
    3. cad_like: Technical CAD-style floor plan
    """
    
    style_prompts = {
        "simple_layout": """Style: Clean, flat, modern schematic layout diagram
    Visual characteristics:
    - Flat top-down interior layout diagram, NOT 3D rendering
    - Clean vector-like visual style with simple geometry
    - Simple complete furniture shapes and blocks
    - Light neutral background with soft contrast
    - Clear text labels for furniture and zones
    - Soft pastel accent colours for emphasis
    - Minimal shadows and depth effects
    - No realistic textures or materials
    - No photorealistic rendering
    - No 3D perspective or cutaway walls
    - No luxury architectural visualisation
    - Clear and easy for clients to understand quickly
    Ensure: Furniture is arranged logically, circulation paths are clear, all required furniture is included.

    SIMPLE LAYOUT CABINET RULES: Represent tall cabinets, wardrobes, bookcases, and shelving units as clear wall-aligned rectangular furniture blocks with labels. Do not depict tall storage as flat objects lying on the floor, floor trays, rugs, or horizontal panels. Show cabinet backs aligned to walls and provide clear front access and walking space in front.""",

        "high_end_3d": """Style: Premium high-end 3D furnished floor plan render
    Visual characteristics:
    - High-end top-down 3D furnished floor plan render
    - Strict orthographic overhead camera view (perfect top-down perspective)
    - Realistic wall thickness and construction details
    - Cutaway walls to show interior clearly
    - Premium materials: wood flooring, stone, quality fabrics
    - Warm soft interior lighting
    - Realistic furniture scale and proportions
    - Complete, coherent furniture pieces (no broken/fragmented items)
    - Refined interior atmosphere and aesthetic
    - Dark neutral background outside the room perimeter
    - Luxury architectural visualisation style
    - No eye-level perspective or room photography
    - No CAD drawing or technical blueprint appearance
    Ensure: Everything looks premium and refined, professional interior design quality.

    CRITICAL CABINET ORIENTATION RULES: All tall storage furniture such as wardrobes, bookcases, glass display cabinets, shelving units, and storage walls must stand upright against walls with clear vertical height cues. Do not depict cabinets or shelves as flat objects lying on the floor. Do not make display cabinets look like floor trays, tables, rugs, or horizontal panels. Cabinet backs should align with walls, with clear front access and walking space in front.
In top-down view, tall cabinets should show front-facing doors/shelves with visible vertical height cues, side panels, shadows, and clear wall alignment. Do not place tall storage furniture floating in the centre of the room unless explicitly requested. Keep floor circulation clear in front of cabinets.""",

        "cad_like": """Style: Clean CAD-style architectural floor plan
    Visual characteristics:
    - Clean top-down 2D line drawing architectural floor plan
    - White or light grey background
    - Black or dark grey wall outlines and structural lines
    - Doors and windows clearly marked with standard symbols
    - Furniture shown as simple plan symbols and blocks
    - Readable labels and dimension marks if appropriate
    - Accurate proportions and scale
    - Minimal or monochrome colour scheme
    - No realistic textures or material appearance
    - No shadows or depth effects
    - No 3D rendering or perspective
    - Close to technical CAD-style layout but presentation-friendly
    - Not a construction drawing, but similar clean aesthetic
    Ensure: Clear, accurate representation of layout, all spatial relationships correct.

    CAD CABINET RULES: Represent tall cabinets, wardrobes, bookcases, shelving units and display cabinets using standard wall-aligned plan symbols. Do not depict tall storage as floor rugs, trays, or horizontal panels. Show cabinet backs aligned to walls and clear front access."""
        }
    
    # Select style-specific preamble
    style_preamble = style_prompts.get(floorplan_style, style_prompts["high_end_3d"])
    
    # Build special instructions based on customer description
    special_instructions = []
    description_lower = customer_description.lower() if customer_description else ""
    
    # Handle life-size figures
    if any(keyword in description_lower for keyword in ["life-size", "等身手办", "等身", "大型手办", "human-height"]):
        special_instructions.append("Include life-size anime display figures prominently as design focal points (human height, 170-180cm).")
    
    # Handle anime collection
    if any(keyword in description_lower for keyword in ["anime", "二次元", "手办", "盲盒", "collectible"]):
        if floorplan_style == "simple_layout":
            special_instructions.append("Show anime collection display areas with organized shelving, refined and mature aesthetic.")
        elif floorplan_style == "high_end_3d":
            special_instructions.append("Premium anime collection display wall with glass cabinets, accent lighting, organized valuable collectibles.")
        else:
            special_instructions.append("Anime collection display area clearly marked, organized shelving and display zones.")
    
    # Handle image analysis if available
    image_analysis_instruction = ""
    if image_analysis and image_analysis.get("summary_zh"):
        image_analysis_instruction = f"\nBased on uploaded reference image analysis:\n{image_analysis.get('layout_analysis', '')}"
    
    # Combine all parts
    final_prompt = f"""{style_preamble}

Base layout requirements:
{base_prompt}

{chr(10).join(special_instructions)}
{image_analysis_instruction}"""
    
    # IMPORTANT: Customer-facing images should not contain English labels.
    # Developer note: Image models may not reliably render Chinese text. For production,
    # the recommended approach is to generate images without embedded labels, then overlay
    # clean Chinese labels in the frontend or a post-processing step.
    # See TODO: implement overlay later if needed.

    # Append strict negative instruction to avoid English labels inside images.
    negative_instruction = (
        "No English words or English labels inside the image. Do not label objects with WINDOW, DOOR, BATHTUB, SHOWER, TOILET, VANITY, CABINET, SOFA, TV, or other English text. "
        "Prefer no text labels inside the image; use visual layout symbols instead. If labels are necessary, use short Simplified Chinese labels only."
    )

    return f"{final_prompt}\n\n{negative_instruction}"


def generate_cad_layout_data(
    room_type: str,
    room_shape: str,
    room_size: str,
    door_position: str,
    window_position: str,
    customer_description: str
) -> CadLayoutData:
    """
    Generate deterministic CAD layout data based on room specifications.
    This creates structured data for SVG rendering instead of relying on image generation.
    
    Returns CadLayoutData with room boundary, door, window, and furniture placement.
    """
    try:
        # Parse room dimensions
        width_m = 3.0
        length_m = 3.0
        
        if room_size and '×' in room_size:
            parts = room_size.replace('米', 'm').replace('m', '').split('×')
            if len(parts) == 2:
                try:
                    width_m = float(parts[0].strip())
                    length_m = float(parts[1].strip())
                except ValueError:
                    pass
        
        # Determine room shape
        shape = 'rectangle'
        if 'L' in room_shape or 'L-shaped' in room_shape or 'L型' in room_shape:
            shape = 'L'
        elif 'Square' in room_shape or 'square' in room_shape or '正方形' in room_shape:
            shape = 'square'
        
        # Normalize door and window positions
        door_pos_normalized = door_position or 'Bottom right'
        window_pos_normalized = window_position or 'Top wall'
        
        # Create room
        room = CadRoom(
            shape=shape,
            width_m=width_m,
            length_m=length_m,
            door_position=door_pos_normalized,
            window_position=window_pos_normalized
        )
        
        # Generate furniture items based on room type
        items: List[CadLayoutItem] = []
        description_lower = (customer_description or "").lower()
        
        # Bathroom specific layout
        if room_type.lower() in ['bathroom', '浴室', 'other'] or 'bathroom' in description_lower or '浴室' in description_lower or '卫生间' in description_lower:
            # Bathroom fixtures layout (for French bathroom example)
            items = [
                CadLayoutItem(
                    type='bathtub',
                    label='浴缸',
                    x=60, y=10,
                    w=30, h=35,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='shower',
                    label='淋浴',
                    x=10, y=60,
                    w=25, h=25,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='toilet',
                    label='马桶',
                    x=45, y=65,
                    w=15, h=18,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='vanity',
                    label='洗手台',
                    x=65, y=65,
                    w=28, h=18,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='cabinet',
                    label='储物柜',
                    x=10, y=10,
                    w=18, h=35,
                    rotation=0,
                    against_wall=True
                ),
            ]
        # Bedroom layout
        elif room_type.lower() in ['bedroom', 'children\'s room', 'children room', '卧室', '儿童房']:
            items = [
                CadLayoutItem(
                    type='bed',
                    label='床',
                    x=10, y=15,
                    w=35, h=45,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='wardrobe',
                    label='衣柜',
                    x=50, y=10,
                    w=45, h=25,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='desk',
                    label='书桌',
                    x=50, y=45,
                    w=35, h=25,
                    rotation=0,
                    against_wall=False
                ),
            ]
        # Living room layout
        elif room_type.lower() in ['living room', 'living_room', '客厅']:
            items = [
                CadLayoutItem(
                    type='sofa',
                    label='沙发',
                    x=10, y=15,
                    w=40, h=28,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='tv',
                    label='电视',
                    x=55, y=20,
                    w=35, h=20,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='table',
                    label='茶几',
                    x=25, y=50,
                    w=25, h=20,
                    rotation=0,
                    against_wall=False
                ),
                CadLayoutItem(
                    type='display_cabinet',
                    label='展示柜',
                    x=10, y=50,
                    w=30, h=35,
                    rotation=0,
                    against_wall=True
                ),
            ]
        # Study/home office layout
        elif room_type.lower() in ['study', '书房']:
            items = [
                CadLayoutItem(
                    type='desk',
                    label='书桌',
                    x=15, y=15,
                    w=40, h=28,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='chair',
                    label='椅子',
                    x=25, y=50,
                    w=15, h=15,
                    rotation=0,
                    against_wall=False
                ),
                CadLayoutItem(
                    type='shelf',
                    label='书架',
                    x=60, y=10,
                    w=35, h=65,
                    rotation=0,
                    against_wall=True
                ),
            ]
        # Default: simple bedroom
        else:
            items = [
                CadLayoutItem(
                    type='bed',
                    label='床',
                    x=10, y=20,
                    w=35, h=45,
                    rotation=0,
                    against_wall=True
                ),
                CadLayoutItem(
                    type='wardrobe',
                    label='衣柜',
                    x=50, y=10,
                    w=45, h=25,
                    rotation=0,
                    against_wall=True
                ),
            ]
        
        # Add special objects from customer description
        if any(keyword in description_lower for keyword in ['life-size', '等身手办', '等身', '大型手办']):
            items.append(CadLayoutItem(
                type='display_cabinet',
                label='手办展示',
                x=65, y=50,
                w=25, h=30,
                rotation=0,
                against_wall=True
            ))
        
        if any(keyword in description_lower for keyword in ['anime', '二次元', '手办', '盲盒', 'collectible', '收集']):
            items.append(CadLayoutItem(
                type='display_cabinet',
                label='收藏柜',
                x=70, y=10,
                w=25, h=35,
                rotation=0,
                against_wall=True
            ))
        
        # Circulation paths (optional)
        circulation = [
            CadCirculation(
                from_point='入口',
                to_point='活动区',
                path=[[15, 5], [15, 50]]
            )
        ]
        
        return CadLayoutData(
            room=room,
            items=items,
            circulation=circulation
        )
    
    except Exception as e:
        # Return minimal valid CAD layout on error
        return CadLayoutData(
            room=CadRoom(
                shape='rectangle',
                width_m=3.0,
                length_m=3.0,
                door_position=door_position,
                window_position=window_position
            ),
            items=[],
            circulation=[]
        )


# OpenAI response generator
def generate_openai_response(request: DesignRequest) -> DesignResponse:
    """
    Generate design response using OpenAI API.
    Raises a safe HTTP error if the upstream request fails.
    """
    try:
        if not OPENAI_CLIENT:
            print("[DEBUG] OpenAI API key not found, using mock mode")
            raise HTTPException(status_code=503, detail="请先在软件设置中配置 API 密钥。")
        
        print("[DEBUG] Using OpenAI mode (gpt-4o-mini)")

        input_mode = resolve_input_mode(request)
        normalized_customer_description = normalize_customer_description(request)
        
        # Analyze uploaded image if provided
        image_analysis = None
        if request.uploaded_image_base64 and request.uploaded_image_mime_type:
            print("[DEBUG] Analyzing uploaded image...")
            image_analysis = analyze_uploaded_image(
                request.uploaded_image_base64,
                request.uploaded_image_mime_type,
                normalized_customer_description
            )
        
        # Safe fallbacks for request fields
        room_type = request.roomType or "room"
        room_shape = request.roomShape or "rectangle"
        door_position = request.doorPosition or "unspecified"
        window_position = request.windowPosition or "unspecified"
        room_size = request.roomSize or "custom size"
        
        # Build the customer context
        room_type_cn = {
            "Bedroom": "卧室",
            "Children's room": "儿童房",
            "Study": "书房",
            "Living room": "客厅",
            "Other": "其他"
        }
        room_type_display = room_type_cn.get(room_type, room_type)
        
        # Build detail options string for system prompt
        detail_options_str = ""
        if request.detail_options:
            detail_map = {
                "preserve_structure": "保留原始户型结构",
                "enhance_storage": "强化收纳空间",
                "enhance_lighting": "强化采光与通透感",
                "reduce_crowding": "减少拥挤感",
                "add_display": "增加展示柜",
                "enhance_luxury": "增加高级感",
                "anime_atmosphere": "增强可爱 / 二次元氛围",
                "chinese_style": "增强新中式氛围",
                "highlight_flow": "突出主要动线",
                "simplify_decor": "减少装饰，保持简洁"
            }
            selected_options = [detail_map.get(opt, opt) for opt in request.detail_options if opt in detail_map]
            if selected_options:
                detail_options_str = f"\n- 用户选择的细节修改选项：{', '.join(selected_options)}"
        
        # System prompt for the AI
        system_prompt = f"""You are an interior design pre-sales assistant for a Chinese interior decoration company. 
Analyze the customer's room specifications and requirements to provide design recommendations.

If an uploaded CAD screenshot, floor plan image, or rough sketch is provided, first interpret the spatial structure from the image. 
Preserve the original structure unless the user explicitly asks to redesign freely. 
Do not invent a completely unrelated room shape.

Respond with valid JSON only, using this exact structure:
{{
  "extracted_keywords": [list of design keywords in Simplified Chinese],
  "design_brief_zh": "Design brief in natural Simplified Chinese",
  "layout_rules": [list of layout guidelines in Simplified Chinese],
  "floorplan_prompt": "English prompt for top-down interior layout concept image generation"
}}

Guidelines:
- extracted_keywords: Extract 5-8 relevant design keywords in Simplified Chinese from customer needs and room specifications
- design_brief_zh: Write a natural, professional design brief in Simplified Chinese addressing customer needs and room context
- layout_rules: Provide 5-7 practical layout guidelines in Simplified Chinese, including room basics, furniture arrangement, and circulation.
  If an uploaded image was analyzed, reference it in the rules (e.g., "根据上传户型图，保留原始 L 型边界...").
- floorplan_prompt: Generate an English prompt for image generation based on room requirements. 
  CRITICAL: Include strong spatial compliance rules:
  - If room_shape is L-shaped, include "L-shaped layout with two perpendicular sections"
  - If room_shape is With balcony, include "attached balcony or extension"
  - ALWAYS include door and window positions from request
  - For single-room requests, ONLY generate that room, not full apartments
  - Preserve room type consistency
  - If description mentions life-size anime figures, include them prominently
  - If description mentions anime collectibles, include display areas
"""
        
        image_reference_note = ""
        if image_analysis and image_analysis.get("summary_zh"):
            image_reference_note = f"\n- 上传的参考图片分析：{image_analysis['layout_analysis'][:300]}"
        
        user_prompt = f"""Customer Information:
- Customer Name: {request.customerName}
- Phone: {request.phoneNumber}
- Community: {request.communityName}
- Room Type: {room_type_display} ({request.roomType})
- Room Size: {request.roomSize}
- Room Shape: {request.roomShape}
- Door Position: {request.doorPosition}
- Window Position: {request.windowPosition}
- Image Reference Mode: {request.image_reference_mode or "无上传图片"}
- Visual Style: {request.floorplan_style}
- Requirements: {normalized_customer_description}
{detail_options_str}
{image_reference_note}

Generate comprehensive design recommendations in the specified JSON format."""
        
        # Call OpenAI Responses API
        response = OPENAI_CLIENT.responses.create(
            model="gpt-4o-mini",
            instructions=system_prompt,
            input=user_prompt,
            temperature=0.7,
            max_output_tokens=1500,
        )
        
        # Parse the response
        response_text = getattr(response, "output_text", "") or ""
        if not response_text.strip():
            raise ValueError("OpenAI Responses API returned empty output_text")

        response_data = extract_json_object(response_text)
        if not response_data.get('design_brief_zh') or not response_data.get('floorplan_prompt'):
            raise ValueError('Incomplete design response')
        
        # Build the design response
        design_brief = append_image_only_brief_note(response_data.get("design_brief_zh", ""), input_mode)
        layout_rules_value = response_data.get("layout_rules", [])
        floorplan_prompt = response_data.get("floorplan_prompt", "")
        normalized_layout_rules = normalize_layout_rules(layout_rules_value)
        normalized_layout_rules = ensure_unclear_image_warning(
            normalized_layout_rules,
            image_analysis_looks_unclear(image_analysis),
        )
        
        # Build style-specific image prompt
        enhanced_floorplan_prompt = build_image_prompt_by_style(
            floorplan_prompt,
            request.floorplan_style or "high_end_3d",
            room_type,
            request.customerDescription,
            image_analysis
        )
        enhanced_floorplan_prompt += (
            f"\nUSER ROOM CONSTRAINTS: size={request.roomSize}; shape={request.roomShape}; "
            f"door={request.doorPosition}; window={request.windowPosition}. "
            "Respect explicitly specified dimensions and openings. If an uploaded reference is provided, "
            "preserve its structural walls and openings unless the user explicitly requests a change. "
            "Do not invent measured dimensions or claim construction accuracy."
        )
        
        # Generate CAD layout data for deterministic rendering
        cad_layout = generate_cad_layout_data(
            room_type,
            room_shape,
            room_size,
            door_position,
            window_position,
            request.customerDescription
        ) if request.floorplan_style == 'cad_like' else None
        
        return DesignResponse(
            extracted_keywords=response_data.get("extracted_keywords", []),
            design_brief_zh=design_brief,
            layout_rules=normalized_layout_rules,
            floorplan_prompt=enhanced_floorplan_prompt,
            image_base64=None,
            image_mime_type=None,
            used_mock=False,
            debug_mode="openai",
            debug_error=None,
            image_prompt_used=None,
            image_reference_used=bool(image_analysis),
            image_reference_summary_zh=image_analysis.get('summary_zh') if image_analysis else None,
            input_basis_zh=input_basis_label(input_mode),
            style_variation_available=True,
            cad_layout_json=cad_layout
        )
    
    except Exception as e:
        error_type = type(e).__name__
        error_message = str(e)
        import traceback
        raise HTTPException(status_code=502, detail=public_error(e)) from e



# Mock data generator based on room type and user input
def generate_mock_response(request: DesignRequest) -> DesignResponse:
    """
    Generate mock design response based on the request.
    In production, this would call AI models for keyword extraction,
    design brief generation, and floor plan image generation.
    """
    
    input_mode = resolve_input_mode(request)
    normalized_customer_description = normalize_customer_description(request)

    # Analyze image if provided
    image_analysis = None
    if request.uploaded_image_base64 and request.uploaded_image_mime_type:
        print("[DEBUG] Analyzing uploaded image in mock mode...")
        image_analysis = analyze_uploaded_image(
            request.uploaded_image_base64,
            request.uploaded_image_mime_type,
            normalized_customer_description
        )
    
    # Safe fallbacks for request fields
    room_type = request.roomType or "room"
    room_size = request.roomSize or "custom size"
    room_shape = request.roomShape or "rectangle"
    door_position = request.doorPosition or "unspecified"
    window_position = request.windowPosition or "unspecified"
    community_name = request.communityName or "该房间"
    customer_description = normalized_customer_description
    
    # Mock keywords based on room type and customer description
    room_type_cn = {
        "Bedroom": "卧室",
        "Children's room": "儿童房",
        "Study": "书房",
        "Living room": "客厅",
        "Other": "其他"
    }
    
    room_type_display = room_type_cn.get(room_type, room_type)
    
    # Default mock keywords in Chinese
    default_keywords = ["明亮", "宽敞", "大落地窗", "书桌", "衣柜收纳", "温暖现代风格", "主要动线"]
    
    # Customize keywords based on room type if needed
    if room_type == "Bedroom":
        keywords = default_keywords
    elif room_type == "Children's room":
        keywords = ["明亮", "安全", "儿童房", "游戏区", "学习区", "趣味", "收纳"]
    elif room_type == "Study":
        keywords = ["安静", "采光", "书桌", "书架", "专注", "舒适", "现代"]
    elif room_type == "Living room":
        keywords = ["宽敞", "会客", "电视墙", "沙发", "通透", "温暖", "现代"]
    else:
        keywords = default_keywords
    
    # Add detail options keywords if provided
    if request.detail_options:
        detail_keywords = {
            "preserve_structure": "户型保留",
            "enhance_storage": "收纳强化",
            "enhance_lighting": "采光优化",
            "reduce_crowding": "通透感",
            "add_display": "展示空间",
            "enhance_luxury": "高级感",
            "anime_atmosphere": "二次元",
            "chinese_style": "新中式",
            "highlight_flow": "动线规划",
            "simplify_decor": "简洁风格"
        }
        for opt in request.detail_options:
            if opt in detail_keywords and detail_keywords[opt] not in keywords:
                keywords.append(detail_keywords[opt])
    
    # Build layout rules including image reference if applicable
    layout_rules_list = [
        f"1. 房间基本信息：{room_type_display}，尺寸{room_size}，形状{room_shape}",
        f"2. 门位置：{door_position}",
        f"3. 窗位置：{window_position}",
        "4. 优先考虑清晰的动线规划，确保从入口到各功能区的流线顺畅",
        "5. 根据房间大小和形状合理安排家具，避免拥挤",
        "6. 充分利用窗户采光，优化空间的采光条件",
        "7. 预留充足的活动空间，提升使用舒适度"
    ]
    
    if image_analysis:
        layout_rules_list.insert(0, "0. 根据上传的参考图片，保留原始空间结构，在此基础上进行优化")
    
    layout_rules = "\n".join(layout_rules_list)
    layout_rules = ensure_unclear_image_warning(layout_rules, image_analysis_looks_unclear(image_analysis))
    
    # Mock design brief in Chinese
    design_brief = f"""客户对{room_type_display}的核心需求包括：明亮宽敞、良好的空间流线、充足的收纳空间、现代风格。
    
针对{community_name}的{room_size}房间（{room_shape}），当前方案仅作为前期沟通的俯视布局概念图，不作为施工图使用。
    
此方案需由专业室内设计师进一步细化完善。"""
    design_brief = append_image_only_brief_note(design_brief, input_mode)

    # Base English prompt for image generation
    base_floorplan_prompt = f"""Top-down interior layout concept for a {room_type.lower()} ({room_size}). 
Room shape: {room_shape}. 
Door position: {door_position}.
Window position: {window_position}.
Show a clean overhead room boundary, furniture blocks with clear labels, 
optimal circulation routes, and functional zoning. 
Use simple complete furniture blocks, realistic scale, soft neutral colours. 
Do not use fragmented furniture, photorealistic perspective, or people."""

    # Add detail options to prompt
    if request.detail_options:
        detail_prompt_map = {
            "preserve_structure": "Preserve original room structure and layout boundaries.",
            "enhance_storage": "Include abundant storage solutions and organized shelving.",
            "enhance_lighting": "Maximize natural light and visual transparency.",
            "reduce_crowding": "Arrange furniture to create a spacious, open feeling.",
            "add_display": "Include display cabinets or showcase areas.",
            "enhance_luxury": "Use premium materials, refined colors, and luxury aesthetics.",
            "anime_atmosphere": "Include anime collectibles display, cute elements.",
            "chinese_style": "Incorporate new Chinese aesthetic elements.",
            "highlight_flow": "Emphasize main circulation paths with clear walking routes.",
            "simplify_decor": "Keep decoration minimal and clean."
        }
        detail_instructions = [detail_prompt_map.get(opt, "") for opt in request.detail_options if opt in detail_prompt_map]
        if detail_instructions:
            base_floorplan_prompt += "\n\nDetail modifications: " + " ".join(detail_instructions)
    
    # Build style-specific image prompt
    enhanced_floorplan_prompt = build_image_prompt_by_style(
        base_floorplan_prompt,
        request.floorplan_style or "high_end_3d",
        room_type,
        customer_description,
        image_analysis
    )

    # Generate CAD layout data for deterministic rendering
    cad_layout = generate_cad_layout_data(
        room_type,
        room_shape,
        room_size,
        door_position,
        window_position,
        customer_description
    ) if request.floorplan_style == 'cad_like' else None

    print("[DEBUG] Using mock mode")
    return DesignResponse(
        extracted_keywords=keywords,
        design_brief_zh=design_brief,
        layout_rules=layout_rules,
        floorplan_prompt=enhanced_floorplan_prompt,
        image_base64=None,
        image_mime_type=None,
        used_mock=True,
        debug_mode="mock",
        debug_error=None,
        image_prompt_used=None,
        image_reference_used=bool(image_analysis),
        image_reference_summary_zh=image_analysis.get('summary_zh') if image_analysis else None,
        input_basis_zh=input_basis_label(input_mode),
        style_variation_available=True,
        cad_layout_json=cad_layout
    )






# Image generation models
class ImageGenerationRequest(BaseModel):
    floorplan_prompt: str
    floorplan_style: str
    room_type: str
    room_size: str
    reference_image_base64: Optional[str] = None
    reference_image_mime_type: Optional[str] = None


class ImageGenerationResponse(BaseModel):
    image_base64: Optional[str] = None
    image_mime_type: Optional[str] = None
    used_mock: bool = True
    debug_mode: str = "image_mock"
    debug_error: Optional[str] = None
    image_prompt_used: Optional[str] = None  # Final enhanced image prompt sent to model


def generate_image_from_prompt(request: ImageGenerationRequest) -> ImageGenerationResponse:
    """Generate an image using OpenAI image generation API."""
    try:
        if not OPENAI_CLIENT:
            print("[DEBUG] OpenAI API key not found, using mock mode for image")
            return ImageGenerationResponse(
                image_base64=None,
                image_mime_type=None,
                used_mock=True,
                debug_mode="image_mock",
                debug_error="请先在软件设置中配置 API 密钥。",
                image_prompt_used=None,
            )

        print(f"[DEBUG] Using OpenAI image generation ({IMAGE_MODEL}, {IMAGE_QUALITY})")

        # The floorplan_prompt already contains style-specific instructions from build_image_prompt_by_style
        # Just use it directly without additional wrapping
        final_prompt = request.floorplan_prompt

        print(f"[DEBUG] Image prompt length: {len(final_prompt)} chars")

        # Call OpenAI image generation (one image per click)
        options = dict(model=IMAGE_MODEL, prompt=final_prompt, size="1536x1024",
                       output_format="png", quality=IMAGE_QUALITY, n=1)
        if request.reference_image_base64:
            reference = image_file(request.reference_image_base64, request.reference_image_mime_type)
            image_response = OPENAI_CLIENT.images.edit(image=reference, **options)
        else:
            image_response = OPENAI_CLIENT.images.generate(**options)

        if not image_response.data:
            error_msg = "Image API returned empty data"
            print(f"[ERROR] {error_msg}")
            return ImageGenerationResponse(
                image_base64=None,
                image_mime_type=None,
                used_mock=True,
                debug_mode="image_mock",
                debug_error=error_msg,
                image_prompt_used=final_prompt,
            )

        image_base64 = getattr(image_response.data[0], "b64_json", None)
        if not image_base64:
            first_item = image_response.data[0]
            available_fields = []

            # Safely inspect fields without leaking any secrets.
            try:
                if hasattr(first_item, "model_dump"):
                    dumped_item = first_item.model_dump()
                    if isinstance(dumped_item, dict):
                        available_fields = sorted(list(dumped_item.keys()))
                elif isinstance(first_item, dict):
                    available_fields = sorted(list(first_item.keys()))
            except Exception:
                available_fields = []

            top_level_fields = []
            try:
                if hasattr(image_response, "model_dump"):
                    dumped_response = image_response.model_dump()
                    if isinstance(dumped_response, dict):
                        top_level_fields = sorted(list(dumped_response.keys()))
                elif isinstance(image_response, dict):
                    top_level_fields = sorted(list(image_response.keys()))
            except Exception:
                top_level_fields = []

            error_msg = (
                "Image API returned no b64_json payload. "
                f"data_item_fields={available_fields or ['unknown']}; "
                f"response_fields={top_level_fields or ['unknown']}"
            )
            print(f"[ERROR] {error_msg}")
            return ImageGenerationResponse(
                image_base64=None,
                image_mime_type=None,
                used_mock=True,
                debug_mode="image_mock",
                debug_error=error_msg,
                image_prompt_used=final_prompt,
            )

        return ImageGenerationResponse(
            image_base64=image_base64,
            image_mime_type="image/png",
            used_mock=False,
            debug_mode="image_openai",
            debug_error=None,
            image_prompt_used=final_prompt,
        )

    except Exception as e:
        error_type = type(e).__name__
        error_message = str(e)
        import traceback
        # Map overly long prompt errors to a user-friendly Chinese message
        if 'string too long' in error_message.lower() or 'expected maximum length' in error_message.lower():
            user_error = '生成失败：提示词过长，系统已阻止发送超长内容，请重新生成或缩短参考内容。'
        else:
            user_error = public_error(e)

        return ImageGenerationResponse(
            image_base64=None,
            image_mime_type=None,
            used_mock=True,
            debug_mode="image_mock",
            debug_error=user_error,
            image_prompt_used=None,
        )


# Style variation models and endpoint
class StyleVariationRequest(BaseModel):
    reference_image_base64: str
    reference_image_mime_type: str
    target_style: str
    original_floorplan_prompt: str
    customer_description: Optional[str] = ""
    room_type: Optional[str] = ""
    room_size: Optional[str] = ""
    room_shape: Optional[str] = ""
    door_position: Optional[str] = ""
    window_position: Optional[str] = ""
    detail_options: Optional[List[str]] = None


class StyleVariationResponse(BaseModel):
    image_base64: Optional[str] = None
    image_mime_type: Optional[str] = None
    used_mock: bool = True
    debug_mode: str = "style_variation_mock"
    debug_error: Optional[str] = None
    target_style: Optional[str] = None
    # Debug helpers
    prompt_length: Optional[int] = None
    has_reference_image: bool = False


def build_style_variation_prompt(reference_image_dataurl: str, target_style: str, original_prompt: str, req: StyleVariationRequest) -> str:
    """
    Build a strong instruction prompt that asks the image model to preserve layout and convert style.
    """
    style_map = {
        'simple_layout': '简洁布局示意图',
        'high_end_3d': '高级 3D 俯视图',
        'cad_like': '接近 CAD 的平面布局图',
    }
    human_style = style_map.get(target_style, target_style)

    core_instruction = (
        "Use the provided reference image as the fixed layout reference. "
        "Preserve the room boundary, room shape, door position, window position, major furniture positions, display cabinet positions, circulation routes, and zoning. "
        "Do not redesign the layout from scratch. Only convert the visual presentation style to the target style."
    )

    # Style-specific rules (concise, per spec)
    style_rules = ""
    if target_style == 'simple_layout':
        style_rules = (
            "Convert the reference layout into a clean flat top-down layout diagram. "
            "Keep room boundary and furniture positions identical. Use simple complete furniture shapes, clear labels, light neutral background, no realistic textures, no 3D, no perspective. "
            "CABINET RULE: Represent tall cabinets, wardrobes, bookcases and shelving as wall-aligned rectangular blocks with labels; do NOT depict them as flat floor trays, rugs, or horizontal panels."
        )
    elif target_style == 'high_end_3d':
        style_rules = (
            "Convert the reference layout into a high-end top-down 3D furnished floor plan render. "
            "Keep room boundary and furniture positions identical. Use realistic wall thickness, cutaway walls, premium materials, warm lighting. No eye-level perspective. "
            "CRITICAL CABINET RULE: All tall storage furniture (wardrobes, bookcases, glass display cabinets, shelving units, storage walls) must stand upright against walls with clear vertical height cues. Do not render cabinets lying flat on the floor or as horizontal trays/tables/rugs. Show front-facing doors/shelves, side panels, shadows and wall alignment, and leave walking space in front."
        )
    elif target_style == 'cad_like':
        style_rules = (
            "Convert the reference layout into a CAD-like top-down 2D floor plan. "
            "Keep room boundary and furniture positions identical. Use clean wall outlines, door/window symbols, furniture plan symbols, minimal colour, no 3D, no perspective. "
            "CAD CABINET RULE: Show tall cabinets as standard wall-aligned plan symbols with backs against walls; do not depict them as floor rugs or horizontal panels."
        )
    else:
        style_rules = f"Convert the reference layout to style: {human_style}. Preserve layout and spatial relationships."

    details = []
    if req.detail_options:
        details.append("Detail options: " + ", ".join(req.detail_options))

    meta = f"RoomType: {req.room_type}; RoomSize: {req.room_size}; RoomShape: {req.room_shape}; Door: {req.door_position}; Window: {req.window_position};"

    # Do NOT include the full base64 data URL in the prompt text. Only indicate whether a reference image was provided.
    has_reference_image = bool(reference_image_dataurl)

    safe_original = truncate_prompt(original_prompt or "", max_chars=8000)
    safe_customer = truncate_prompt(req.customer_description or "", max_chars=2000)

    final_prompt = (
        f"Reference image provided: {str(has_reference_image)}\n\n"
        f"{core_instruction}\n\n"
        f"STYLE CONVERSION: {style_rules}\n\n"
        f"ORIGINAL_PROMPT_SUMMARY: {safe_original}\n\n"
        f"CUSTOMER_DESCRIPTION_SUMMARY: {safe_customer}\n"
        f"{meta}\n"
        f"{(' '.join(details)) if details else ''}\n\n"
        "Return a single top-down image that changes only the visual style while keeping spatial arrangement."
    )

    # Developer comment: Image models often produce English text labels. Prefer generating
    # label-free images and overlaying localized Chinese labels later in the frontend.
    negative_instruction = (
        "No English words or English labels inside the image. Do not label objects with WINDOW, DOOR, BATHTUB, SHOWER, TOILET, VANITY, CABINET, SOFA, TV, or other English text. "
        "Prefer no text labels inside the image; use visual layout symbols instead. If labels are necessary, use short Simplified Chinese labels only."
    )

    return f"{final_prompt}\n\n{negative_instruction}"


@app.post('/generate-style-variation')
def generate_style_variation(request: StyleVariationRequest) -> StyleVariationResponse:
    """
    Generate a style-converted image while preserving the spatial layout from a reference image.
    """
    try:
        # Validate reference
        if not request.reference_image_base64:
            return StyleVariationResponse(used_mock=True, debug_mode='style_variation_mock', debug_error='请先设置布局参考图。', target_style=request.target_style)

        # Record presence of reference
        has_reference_image = True

        # Truncate long text fields to safe sizes
        request.original_floorplan_prompt = truncate_prompt(request.original_floorplan_prompt or "", max_chars=8000)
        request.customer_description = truncate_prompt(request.customer_description or "", max_chars=2000)

        # Construct a concise prompt without embedding base64
        final_prompt = build_style_variation_prompt("provided", request.target_style, request.original_floorplan_prompt, request)
        prompt_len = len(final_prompt)
        print(f"[DEBUG] Style variation prompt length: {prompt_len}; has_reference_image={has_reference_image}")

        # Require OpenAI client for real generation
        if not OPENAI_CLIENT:
            return StyleVariationResponse(image_base64=None, image_mime_type=None, used_mock=True, debug_mode='style_variation_mock', debug_error='请先在软件设置中配置 API 密钥。', target_style=request.target_style, prompt_length=prompt_len, has_reference_image=has_reference_image)

        # Try to call an image-edit/reference-image API with the provided reference image.
        # Decode base64 into a temporary file and attempt an "edit" style call.
        try:
            img_bytes = base64.b64decode(request.reference_image_base64)
        except Exception as e:
            return StyleVariationResponse(image_base64=None, image_mime_type=None, used_mock=True, debug_mode='style_variation_mock', debug_error=f'参考图解码失败：{type(e).__name__}: {str(e)}', target_style=request.target_style, prompt_length=prompt_len, has_reference_image=has_reference_image)

        tmp_path = None
        try:
            # Attempt an image edit/variation call that accepts an input image.
            try:
                image_response = OPENAI_CLIENT.images.edit(
                    model=IMAGE_MODEL,
                    image=image_file(request.reference_image_base64, request.reference_image_mime_type),
                    quality=IMAGE_QUALITY,
                    prompt=final_prompt,
                    size="1536x1024",
                    output_format="png",
                    n=1,
                )
            except Exception as e:
                # If the SDK doesn't support edit/reference-image in this environment,
                # return a clear debug error as required.
                return StyleVariationResponse(image_base64=None, image_mime_type=None, used_mock=True, debug_mode='style_variation_mock', debug_error=public_error(e), target_style=request.target_style, prompt_length=prompt_len, has_reference_image=has_reference_image)

            # Parse response for base64 payload
            if not getattr(image_response, 'data', None):
                return StyleVariationResponse(image_base64=None, image_mime_type=None, used_mock=True, debug_mode='style_variation_mock', debug_error='图片接口未返回数据', target_style=request.target_style, prompt_length=prompt_len, has_reference_image=has_reference_image)

            first = image_response.data[0]
            b64 = getattr(first, 'b64_json', None)
            if not b64:
                # Try dict access
                try:
                    if isinstance(first, dict):
                        b64 = first.get('b64_json')
                except Exception:
                    b64 = None

            if not b64:
                return StyleVariationResponse(image_base64=None, image_mime_type=None, used_mock=True, debug_mode='style_variation_mock', debug_error='图片接口返回但不包含 base64 字段', target_style=request.target_style, prompt_length=prompt_len, has_reference_image=has_reference_image)

            return StyleVariationResponse(image_base64=b64, image_mime_type='image/png', used_mock=False, debug_mode='style_variation_openai', debug_error=None, target_style=request.target_style, prompt_length=prompt_len, has_reference_image=has_reference_image)

        finally:
            try:
                if tmp_path and os.path.exists(tmp_path):
                    os.unlink(tmp_path)
            except Exception:
                pass

    except Exception as e:
        error_type = type(e).__name__
        error_message = str(e)
        if 'string too long' in error_message.lower() or 'expected maximum length' in error_message.lower():
            user_error = '生成失败：提示词过长，系统已阻止发送超长内容，请重新生成或缩短参考内容。'
        else:
            user_error = public_error(e)
        return StyleVariationResponse(image_base64=None, image_mime_type=None, used_mock=True, debug_mode='style_variation_mock', debug_error=user_error, target_style=request.target_style)



@app.get("/health")
async def health_check():
    """Health check endpoint"""
    return {"status": "ok", "version": "0.3.0", "configured": OPENAI_CLIENT is not None, "image_model": IMAGE_MODEL, "quality": IMAGE_QUALITY}


@app.post("/full-generate")
def full_generate(request: DesignRequest) -> DesignResponse:
    """
    Main endpoint for generating design concepts.
    
    Accepts:
    - customerName: Customer name
    - phoneNumber: Customer phone number
    - communityName: Community/estate name
    - roomType: Type of room (Bedroom, Children's room, Study, Living room, Other)
    - roomSize: Room dimensions (e.g., "3.0m × 3.0m" or custom)
    - roomShape: Room shape (Rectangle, Square, L-shaped, With balcony, Unsure)
    - doorPosition: Door location (Bottom left, Bottom right, Top left, Top right, Unsure)
    - windowPosition: Window location (Top wall, Left wall, Right wall, Bottom wall, Large floor-to-ceiling window, Unsure)
    - customerDescription: Detailed customer requirements and preferences
    
    Returns:
    - extracted_keywords: List of design keywords in Chinese
    - design_brief_zh: Design brief/summary in Chinese
    - layout_rules: Layout planning guidelines in Chinese
    - floorplan_prompt: Prompt for image generation (in English)
    - image_base64: Generated floor plan image (null for mock)
    - image_mime_type: MIME type of generated image (null for mock)
    - used_mock: Flag indicating if mock data was used
    """
    
    # Require at least text or image input.
    if resolve_input_mode(request) == "none":
        raise HTTPException(status_code=400, detail="请填写客户描述，或上传户型图 / CAD截图 / 草图。")

    # Ensure image-only submissions do not fail downstream.
    request.customerDescription = normalize_customer_description(request)

    # Call OpenAI if available, otherwise use mock
    response = generate_openai_response(request)
    return response


@app.post("/generate-image")
def generate_image(request: ImageGenerationRequest) -> ImageGenerationResponse:
    """
    Generate an image from the floor plan prompt.
    
    Accepts:
    - floorplan_prompt: English prompt for image generation
    - floorplan_style: Visual style (simple_layout, high_end_3d, cad_like)
    - room_type: Type of room for context
    - room_size: Size of room for context
    
    Returns:
    - image_base64: Generated image in base64 format (or null if failed)
    - image_mime_type: MIME type of the image (image/png)
    - used_mock: Whether mock image was used
    - debug_mode: "image_openai" or "image_mock"
    - debug_error: Error message if any
    """
    response = generate_image_from_prompt(request)
    print(f"Image generation response: debug_mode={response.debug_mode}, has_image={response.image_base64 is not None}, error={response.debug_error}")
    return response


from studio import create_studio_router
app.include_router(create_studio_router(lambda: (OPENAI_CLIENT, IMAGE_QUALITY)))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)
