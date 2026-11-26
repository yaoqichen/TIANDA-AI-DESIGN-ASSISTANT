# Tianda AI Design Assistant - Backend

FastAPI-based backend for the Tianda AI Design Assistant. Provides design concept generation endpoints with mock data for development.

## Setup

### Prerequisites
- Python 3.9 or higher
- pip

### Installation

1. Navigate to the backend directory:
```bash
cd backend
```

2. Create a virtual environment:
```bash
python -m venv .venv
```

3. Activate the virtual environment:

**On Windows:**
```bash
.venv\Scripts\activate
```

**On macOS/Linux:**
```bash
source .venv/bin/activate
```

4. Install dependencies:
```bash
pip install -r requirements.txt
```

5. (Optional) Create a `.env` file based on `.env.example`:
```bash
copy .env.example .env
```

### Running the Server

Start the development server with auto-reload:
```bash
uvicorn main:app --reload --port 8000
```

The API will be available at:
- **Main API**: http://localhost:8000
- **Interactive API docs (Swagger UI)**: http://localhost:8000/docs
- **Alternative API docs (ReDoc)**: http://localhost:8000/redoc

## API Endpoints

### GET /health
Health check endpoint to verify the server is running.

**Response:**
```json
{
  "status": "ok"
}
```

### POST /full-generate
Generate design concept with keywords, brief, layout rules, and floor plan prompt.

**Request Body:**
```json
{
  "customerName": "string",
  "phoneNumber": "string",
  "communityName": "string",
  "roomType": "string (Bedroom, Children's room, Study, Living room, Other)",
  "roomSize": "string (e.g., 3.0m × 3.0m)",
  "roomShape": "string (Rectangle, Square, L-shaped, With balcony, Unsure)",
  "doorPosition": "string (Bottom left, Bottom right, Top left, Top right, Unsure)",
  "windowPosition": "string (Top wall, Left wall, Right wall, Bottom wall, Large floor-to-ceiling window, Unsure)",
  "customerDescription": "string"
}
```

**Response:**
```json
{
  "extracted_keywords": ["keyword1", "keyword2"],
  "design_brief_zh": "Design brief in Chinese",
  "layout_rules": "Layout planning guidelines in Chinese",
  "floorplan_prompt": "Prompt for image generation in English",
  "image_base64": null,
  "image_mime_type": null,
  "used_mock": true
}
```

## Development Notes

### Current Status
- ✓ Mock data endpoints working
- ⏳ OpenAI API integration (placeholder)
- ⏳ Image generation support (placeholder)
- ⏳ Speech-to-text transcription (placeholder)

### Future Enhancements
1. OpenAI GPT integration for keyword extraction and design brief generation
2. DALL-E integration for floor plan image generation
3. Speech-to-text for audio transcription
4. Database integration for project history
5. User authentication and authorization

## CORS Configuration

The backend is configured to accept requests from:
- `http://localhost:3000` (frontend development server)

To modify allowed origins, edit the `allow_origins` parameter in `main.py`.

## Project Structure

```
backend/
├── main.py              # FastAPI application entry point
├── requirements.txt     # Python dependencies
├── .env.example         # Example environment variables
├── .gitignore          # Git ignore file
└── README.md           # This file
```
