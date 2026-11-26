# 天达 AI 设计前置助手

> V3 桌面版（0.3.0）：支持 Windows x64 安装包、Image 2.5、多区域标注修正、风格色调调整、房间透视效果图和本地版本历史。操作说明见 [STUDIO_GUIDE.md](STUDIO_GUIDE.md)，部署和构建说明见 [DEPLOYMENT.md](DEPLOYMENT.md)。下方保留第一版历史说明，运行方式与部分状态已不适用于桌面版。

本地化的前期设计辅助工具（版本 1）。

## 项目简介

天达 AI 设计前置助手用于将客户对房间的模糊需求整理为前期沟通用的俯视布局概念图，并支持手动触发 AI 生成俯视图、放大预览与下载。前端使用 Next.js + Tailwind，后端使用 FastAPI 并通过 OpenAI 提供文本与图像生成功能（需自行配置 API key）。

## 版本 1 功能
- 客户需求输入
- AI 提取关键词
- AI 生成设计概要
- AI 生成高级俯视图提示词
- 手动生成 AI 俯视图（按需触发，避免自动消耗额度）
- 放大查看图片（模态大图预览）
- 下载图片（PNG）

## 未包含（暂不支持）
- 语音转文字
- 施工图生成
- CAD 图纸生成

## 本地安装（快速指南）
请在 Windows 环境下按以下步骤准备并运行：

1. 安装 Node.js LTS（例如 18/20）。
2. 安装 Python 3.11 或 3.12（建议）。
3. 在项目根目录双击 `首次安装依赖.bat`（仅首次安装依赖时运行）：

```bat
首次安装依赖.bat
```

该脚本会创建后端虚拟环境 `backend\.venv`（如不存在）、安装后端依赖并运行 `npm install` 安装前端依赖。

4. 填写 OpenAI API Key：打开 `backend\.env`，将 `OPENAI_API_KEY` 设置为你的 key。如果不存在，双击 `启动天达AI设计助手.bat`，脚本会从 `backend\.env.example` 创建一个模板文件并提示你填写。

5. 启动应用（双击）：

```bat
启动天达AI设计助手.bat
```

该脚本会在两个新命令窗口中分别启动后端和前端，然后在浏览器打开 `http://localhost:3000`（默认端口）。

## 安全提示
- 请不要将 `backend/.env` 上传到公共仓库。请勿泄露 OpenAI API Key。
- 如果 API Key 泄露，请立即在 OpenAI 控制台撤销并重置。

## 使用注意
- AI 生成的布局仅作为概念沟通使用，不可直接作为施工图。
- 一切最终设计需由专业室内设计师审核并转换为施工图纸。

## 常用启动命令（手动）
- 后端（在 `backend` 目录）：

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --port 8000
```

- 前端（在项目根目录）：

```powershell
npm.cmd run dev
```

## 文件清单（新增）
- `启动天达AI设计助手.bat` — 一键启动脚本
- `首次安装依赖.bat` — 首次安装依赖的辅助脚本
- `backend/.env.example` — 后端环境变量示例（请复制为 `backend/.env` 并填写 API Key）

---
如需更多帮助或定制化部署，请告知我想要的改进。祝测试顺利！
# Tianda AI Design Assistant - MVP

A modern web application for interior design layout generation. This MVP helps a Chinese interior decoration company quickly convert customer ideas into top-down room layout concepts for early-stage communication and planning.

## Project Purpose

The Tianda AI Design Assistant streamlines the interior design process by:
- Collecting customer requirements and room specifications through an intuitive form
- Extracting key design insights from customer descriptions
- Generating conceptual top-down floor plans for discussion
- Providing design briefs and layout guidelines in Chinese

The system is designed for Chinese interior decoration companies and all user-facing content is in Simplified Chinese.

## Current Features

### Frontend (Next.js + TypeScript + Tailwind CSS)
✅ **Project Information Form**
- Customer name, phone number, community/estate name
- Room type selector (卧室, 儿童房, 书房, 客厅, 其他)
- Room size selector with custom size option (3.0米 × 3.0米, etc.)
- Room shape selector (长方形, 正方形, L 型, 带阳台, 不确定)
- Door position selector (左下角, 右下角, 左上角, 右上角, 不确定)
- Window position selector (上侧墙, 左侧墙, 右侧墙, 下侧墙, 大落地窗, 不确定)

✅ **Customer Description Input**
- Large textarea for detailed requirements
- Audio file upload support (display only, transcription not yet implemented)

✅ **Design Results Display**
- **提取的关键词 (Extracted Keywords)**: Design keywords from backend analysis
- **设计概要 (Design Brief)**: Detailed design brief in Chinese
- **俯视布局生成提示词 (Layout Prompt)**: English prompt for image generation
- **户型图预览 (Floor Plan Preview)**: CSS-based top-down room layout with furniture blocks
  - Room boundary with shape customization
  - Door, window, bed, wardrobe, and desk blocks
  - Main circulation line indicator
  - Responsive design with labels

✅ **Backend Integration**
- Async POST request to backend `/full-generate` endpoint
- Loading state with spinner animation
- Error handling with user-friendly messages
- Smart fallback to frontend mock data if backend unavailable
- Connection status indicator (green for backend, blue for fallback)

✅ **Responsive Design**
- Desktop and mobile layouts
- Card-based design with rounded corners and subtle shadows
- Clean, modern, business-like interface
- Two-column layout on desktop, single-column on mobile

✅ **Debug Logging**
- Console logs for payload sent to backend
- Console logs for backend response received
- Console logs for frontend fallback usage

### Backend (FastAPI + Python)
✅ **Health Check Endpoint**
- `GET /health` returns `{"status": "ok"}`

✅ **Design Generation Endpoint**
- `POST /full-generate` accepts form data
- Request validation with Pydantic models
- Mock response generation with Chinese content:
  - `extracted_keywords`: Array of design keywords in Chinese
  - `design_brief_zh`: Design brief/summary in Chinese
  - `layout_rules`: Layout planning guidelines in Chinese
  - `floorplan_prompt`: English prompt for image generation
  - `image_base64`: null (placeholder for future)
  - `image_mime_type`: null (placeholder for future)
  - `used_mock`: true (indicates mock data in use)

✅ **CORS Configuration**
- Accepts requests from `http://localhost:3000` (frontend)
- Allows all methods and headers for development

✅ **Context-Aware Mock Data**
- Keywords customized by room type (卧室, 儿童房, 书房, 客厅)
- Design briefs reference customer and community information
- Layout guidelines based on room specifications

## Architecture

```
TIANDA-AI-DESIGN-ASSISTANT/
├── app/
│   ├── page.tsx              # Main frontend page with form and results
│   ├── layout.tsx            # Root layout with metadata
│   └── globals.css           # Global styles
├── backend/
│   ├── main.py               # FastAPI application
│   ├── requirements.txt      # Python dependencies
│   ├── .env.example          # Environment variables template
│   └── README.md             # Backend setup instructions
├── package.json              # Frontend dependencies
├── tsconfig.json             # TypeScript configuration
├── tailwind.config.ts        # Tailwind CSS configuration
├── postcss.config.mjs        # PostCSS configuration
├── next.config.mjs           # Next.js configuration
└── README.md                 # This file
```

## How to Run - Frontend

### Prerequisites
- Node.js 18+ and npm
- Port 3000 available

### Setup

1. Navigate to the project root:
```bash
cd TIANDA-AI-DESIGN-ASSISTANT
```

2. Install dependencies:
```bash
npm install
```

3. Start the development server:
```bash
npm run dev
```

4. Open in browser:
```
http://localhost:3000
```

### Available Scripts
- `npm run dev` - Start development server with hot reload
- `npm run build` - Build for production
- `npm start` - Start production server
- `npm run lint` - Run ESLint

## How to Run - Backend

### Prerequisites
- Python 3.9+
- Port 8000 available

### Setup

1. Navigate to the backend directory:
```bash
cd backend
```

2. Create a virtual environment:
```bash
python -m venv .venv
```

3. Activate the virtual environment:

**Windows:**
```bash
.venv\Scripts\activate
```

**macOS/Linux:**
```bash
source .venv/bin/activate
```

4. Install dependencies:
```bash
pip install -r requirements.txt
```

5. (Optional) Create `.env` file from template:
```bash
copy .env.example .env
```

6. Start the server:
```bash
uvicorn main:app --reload --port 8000
```

### API Documentation
Once running, visit:
- **Interactive API docs (Swagger UI)**: http://localhost:8000/docs
- **Alternative docs (ReDoc)**: http://localhost:8000/redoc

## Current Mock Backend Status

The backend currently returns **static mock data** for development and testing:

### /full-generate Endpoint
**Input:** Form data (customer name, room type, dimensions, etc.)

**Output Example:**
```json
{
  "extracted_keywords": ["明亮", "宽敞", "大落地窗", "书桌", "衣柜收纳", "温暖现代风格", "主要动线"],
  "design_brief_zh": "客户对卧室的核心需求包括：明亮宽敞、良好的空间流线、充足的收纳空间、现代风格。\n\n针对[小区名称]的3.0米 × 3.0米房间（长方形），当前方案仅作为前期沟通的俯视布局概念图，不作为施工图使用。\n\n此方案需由专业室内设计师进一步细化完善。",
  "layout_rules": "1. 房间基本信息：卧室，尺寸3.0米 × 3.0米，形状长方形\n2. 门位置：右下角\n3. 窗位置：上侧墙\n4. 优先考虑清晰的动线规划，确保从入口到各功能区的流线顺畅\n5. 根据房间大小和形状合理安排家具，避免拥挤\n6. 充分利用窗户采光，优化空间的采光条件\n7. 预留充足的活动空间，提升使用舒适度",
  "floorplan_prompt": "Top-down interior layout concept for a bedroom (3.0m × 3.0m). Room shape: 长方形. Door position: 右下角. Window position: 上侧墙. Show a clean overhead room boundary, furniture blocks with clear labels, optimal circulation routes, and functional zoning. Use simple complete furniture blocks, realistic scale, soft neutral colours. Do not use fragmented furniture, photorealistic perspective, or people.",
  "image_base64": null,
  "image_mime_type": null,
  "used_mock": true
}
```

**Context-Aware Behavior:**
- Keywords are customized based on room type (different for 卧室, 儿童房, 书房, 客厅)
- Design brief includes customer and community information
- Layout rules reference door, window, and room dimensions from form
- English floorplan prompt is formatted with all room specifications

## Technology Stack

### Frontend
- **Framework**: Next.js 15.3
- **Language**: TypeScript
- **Styling**: Tailwind CSS 3.4
- **UI Components**: React 19 with server/client rendering
- **Fonts**: Space Grotesk, Plus Jakarta Sans (Google Fonts)

### Backend
- **Framework**: FastAPI 0.104
- **Server**: Uvicorn 0.24
- **Data Validation**: Pydantic 2.5
- **CORS**: FastAPI middleware
- **Environment**: Python-dotenv

## Next Steps - Future Integrations

### 1. OpenAI Text Model Integration
**Goal**: Replace mock keywords and design briefs with AI-generated content

**Implementation:**
- Add OpenAI API key to `.env`
- Create `backend/services/openai_service.py`
- Implement keyword extraction from customer description using `gpt-4-turbo` or `gpt-3.5-turbo`
- Generate contextual design briefs based on room type and requirements
- Generate layout guidelines from specifications

**Frontend Impact**: None - same API response format

**Example:**
```python
# backend/services/openai_service.py
async def extract_keywords(customer_description: str, room_type: str) -> List[str]:
    """Use GPT to extract design keywords"""
    # Implementation

async def generate_design_brief(request: DesignRequest) -> str:
    """Use GPT to generate design brief in Chinese"""
    # Implementation
```

### 2. OpenAI Image Generation Integration
**Goal**: Generate actual floor plan images from prompts

**Implementation:**
- Add DALL-E integration for image generation
- Generate floor plans from `floorplan_prompt`
- Return image as base64-encoded PNG
- Cache generated images for performance

**API Changes:**
- `image_base64` will contain actual generated image data
- `image_mime_type` will be "image/png"
- `used_mock` will be false

**Frontend Impact**: Minor - replace CSS floor plan with generated image when available

**Example:**
```python
# backend/services/image_service.py
async def generate_floorplan_image(prompt: str, size: str = "1024x1024") -> Tuple[str, str]:
    """Generate floor plan image using DALL-E 3"""
    # Returns base64 image and mime type
```

### 3. Speech-to-Text Integration
**Goal**: Transcribe customer audio recordings

**Implementation:**
- Add OpenAI Whisper API support in backend
- Create file upload handler for audio files
- Transcribe to text and optionally translate to English if needed
- Auto-populate or augment customer description field

**Frontend Changes:**
- Parse and display transcription result
- Add transcription status indicator
- Allow user to edit/refine transcribed text

**New Endpoint:**
```
POST /transcribe
- Accept: multipart/form-data with audio file
- Return: {"transcription": "text", "language": "zh-CN"}
```

### 4. Additional Future Enhancements
- [ ] Database integration for project history
- [ ] User authentication and role management
- [ ] Project export (PDF, image, specifications)
- [ ] Collaboration features (share, comment, version control)
- [ ] Advanced room shapes and complex layouts
- [ ] 3D visualization (optional)
- [ ] Integration with CAD software
- [ ] Analytics and usage tracking

## Development Workflow

### Making Changes

1. **Frontend changes**: Edit files in `app/` directory
   - Changes auto-reload via Next.js dev server
   - TypeScript errors show in console and browser

2. **Backend changes**: Edit files in `backend/` directory
   - Run with `uvicorn main:app --reload --port 8000`
   - API automatically reloads on file changes

3. **Testing the integration**:
   - Frontend at http://localhost:3000
   - Backend at http://localhost:8000
   - Fill form and click "生成俯视布局概念图"
   - Check browser console for debug logs
   - Check backend terminal for logs

### Debug Tips

**Frontend Console (Browser DevTools):**
- `"Payload sent to backend:"` - Shows form data being sent
- `"Backend response used in UI:"` - Shows backend response
- `"Frontend fallback mock used"` - Indicates backend not connected

**Backend Terminal:**
- `"Backend response: {...}"` - Shows response before sending to frontend
- Look for 200 OK status codes for successful requests
- Check for CORS errors if frontend cannot connect

## Project Status

### Completed ✅
- Frontend MVP with complete form and UI
- Backend API structure with mock responses
- Chinese language localization
- CORS configuration
- Error handling and loading states
- Connection status indicators
- Debug logging

### In Development 🔄
- OpenAI API integration preparation

### Planned 📋
- Speech-to-text transcription
- Database integration
- User authentication

## License

This project is proprietary software for Tianda Interior Design Company.

## Support

For issues or questions, please contact the development team.

---

**Last Updated**: May 7, 2026  
**MVP Version**: 0.1.0
