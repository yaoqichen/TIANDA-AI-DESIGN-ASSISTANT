'use client';

import { ChangeEvent, FormEvent, ReactNode, useMemo, useState, useRef } from 'react';
import { ImageStudio, StudioHandle } from './ImageStudio';
import { apiFetch } from './api';
import { DesktopSettings } from './DesktopSettings';
import { CadFloorPlanPreview, CadLayoutData } from './CadFloorPlanPreview';

// Backend API types
interface BackendRequest {
  customerName: string;
  phoneNumber: string;
  communityName: string;
  roomType: string;
  roomSize: string;
  roomShape: string;
  doorPosition: string;
  windowPosition: string;
  customerDescription: string;
  floorplan_style: string;
  uploaded_image_base64?: string | null;
  uploaded_image_mime_type?: string | null;
  image_reference_mode?: string | null;
  detail_options?: string[];
}

interface BackendResponse {
  extracted_keywords?: string[];
  design_brief_zh?: string;
  layout_rules?: string;
  floorplan_prompt?: string;
  image_base64?: string | null;
  image_mime_type?: string | null;
  used_mock?: boolean;
  debug_mode?: string;
  debug_error?: string | null;
  image_reference_used?: boolean;
  image_reference_summary_zh?: string | null;
  input_basis_zh?: string;
  style_variation_available?: boolean;
  cad_layout_json?: CadLayoutData | null;
}

type RoomType = 'Bedroom' | "Children's room" | 'Study' | 'Living room' | 'Other';
type RoomSize = '3.0m × 2.5m' | '3.0m × 3.0m' | '3.5m × 3.0m' | '4.0m × 3.5m' | 'Custom size';
type RoomShape = 'Rectangle' | 'Square' | 'L-shaped' | 'With balcony' | 'Unsure';
type DoorPosition = 'Bottom left' | 'Bottom right' | 'Top left' | 'Top right' | 'Unsure';
type WindowPosition =
  | 'Top wall'
  | 'Left wall'
  | 'Right wall'
  | 'Bottom wall'
  | 'Large floor-to-ceiling window'
  | 'Unsure';

type FloorplanStyle = 'simple_layout' | 'high_end_3d' | 'cad_like';

const floorplanStyleOptions: FloorplanStyle[] = ['simple_layout', 'high_end_3d', 'cad_like'];

const floorplanStyleDisplay: Record<FloorplanStyle, string> = {
  'simple_layout': '简洁布局示意图',
  'high_end_3d': '高级 3D 俯视图',
  'cad_like': '接近 CAD 的平面布局图',
};

const roomTypeOptions: RoomType[] = ['Bedroom', "Children's room", 'Study', 'Living room', 'Other'];
const roomSizeOptions: RoomSize[] = ['3.0m × 2.5m', '3.0m × 3.0m', '3.5m × 3.0m', '4.0m × 3.5m', 'Custom size'];
const roomShapeOptions: RoomShape[] = ['Rectangle', 'Square', 'L-shaped', 'With balcony', 'Unsure'];
const doorPositionOptions: DoorPosition[] = ['Bottom left', 'Bottom right', 'Top left', 'Top right', 'Unsure'];
const windowPositionOptions: WindowPosition[] = [
  'Top wall',
  'Left wall',
  'Right wall',
  'Bottom wall',
  'Large floor-to-ceiling window',
  'Unsure',
];

// Display mappings from English to Chinese
const roomTypeDisplay: Record<RoomType, string> = {
  'Bedroom': '卧室',
  "Children's room": '儿童房',
  'Study': '书房',
  'Living room': '客厅',
  'Other': '其他',
};

const roomSizeDisplay: Record<RoomSize, string> = {
  '3.0m × 2.5m': '3.0米 × 2.5米',
  '3.0m × 3.0m': '3.0米 × 3.0米',
  '3.5m × 3.0m': '3.5米 × 3.0米',
  '4.0m × 3.5m': '4.0米 × 3.5米',
  'Custom size': '自定义尺寸',
};

const roomShapeDisplay: Record<RoomShape, string> = {
  'Rectangle': '长方形',
  'Square': '正方形',
  'L-shaped': 'L 型',
  'With balcony': '带阳台',
  'Unsure': '不确定',
};

const doorPositionDisplay: Record<DoorPosition, string> = {
  'Bottom left': '左下角',
  'Bottom right': '右下角',
  'Top left': '左上角',
  'Top right': '右上角',
  'Unsure': '不确定',
};

const windowPositionDisplay: Record<WindowPosition, string> = {
  'Top wall': '上侧墙',
  'Left wall': '左侧墙',
  'Right wall': '右侧墙',
  'Bottom wall': '下侧墙',
  'Large floor-to-ceiling window': '大落地窗',
  'Unsure': '不确定',
};

// Image reference modes
const imageReferenceModes = [
  { value: 'reference_only', label: '仅作为参考' },
  { value: 'optimize_layout', label: '基于原图优化布局' },
  { value: 'preserve_structure', label: '尽量保留原始结构并重新美化' },
  { value: 'extract_structure', label: '从原图提取结构生成新俯视图' },
];

// Detail modification options
const detailOptions = [
  { value: 'preserve_structure', label: '保留原始户型结构' },
  { value: 'enhance_storage', label: '强化收纳空间' },
  { value: 'enhance_lighting', label: '强化采光与通透感' },
  { value: 'reduce_crowding', label: '减少拥挤感' },
  { value: 'add_display', label: '增加展示柜' },
  { value: 'enhance_luxury', label: '增加高级感' },
  { value: 'anime_atmosphere', label: '增强可爱 / 二次元氛围' },
  { value: 'chinese_style', label: '增强新中式氛围' },
  { value: 'highlight_flow', label: '突出主要动线' },
  { value: 'simplify_decor', label: '减少装饰，保持简洁' },
];

const keywordList = [
  'bright',
  'spacious',
  'floor-to-ceiling window',
  'desk',
  'wardrobe storage',
  'warm modern style',
  'clear circulation',
];

const designBrief =
  '客户希望房间整体明亮、宽敞，并带有温暖的现代风格。核心需求包括大窗户、靠窗书桌、充足衣柜收纳，以及从门口到床和书桌之间的清晰动线。当前方案仅作为前期沟通的俯视布局概念图，不作为施工图使用。';

const layoutPrompt =
  'Top-down interior layout concept for a rectangular bedroom. Show a clean overhead room boundary, one door, one large window, one complete bed block, one continuous wardrobe block, and one desk near the window. Use simple complete furniture blocks, realistic scale, clear circulation, and soft neutral colours. Do not use fragmented furniture, broken cabinets, photorealistic perspective, people, or messy decoration.';

const defaultFormState = {
  customerName: '',
  phoneNumber: '',
  communityName: '',
  roomType: 'Bedroom' as RoomType,
  roomSize: '3.0m × 3.0m' as RoomSize,
  customWidth: '3.0',
  customLength: '3.0',
  roomShape: 'Rectangle' as RoomShape,
  doorPosition: 'Bottom right' as DoorPosition,
  windowPosition: 'Top wall' as WindowPosition,
  floorplan_style: 'high_end_3d' as FloorplanStyle,
  customerDescription: '',
  uploadedImageBase64: null as string | null,
  uploadedImageMimeType: null as string | null,
  imageReferenceMode: 'preserve_structure' as string,
  detailOptionsSelected: [] as string[],
};

function getCustomSizeLabel(width: string, length: string) {
  const formattedWidth = width.trim() || '0';
  const formattedLength = length.trim() || '0';
  return `${formattedWidth}m × ${formattedLength}m`;
}

function getSelectedSizeLabel(state: typeof defaultFormState) {
  const sizeValue = state.roomSize === 'Custom size'
    ? `${state.customWidth}m × ${state.customLength}m`
    : state.roomSize;
  // For display, convert meter format to Chinese
  if (sizeValue.includes('m × ')) {
    return sizeValue.replace(/m/g, '米');
  }
  return roomSizeDisplay[state.roomSize];
}

function getDoorPlacement(position: DoorPosition) {
  switch (position) {
    case 'Bottom left':
      return { style: { left: '10%', bottom: '-1px' } };
    case 'Bottom right':
      return { style: { right: '10%', bottom: '-1px' } };
    case 'Top left':
      return { style: { left: '10%', top: '-1px' } };
    case 'Top right':
      return { style: { right: '10%', top: '-1px' } };
    default:
      return { style: { left: '50%', bottom: '-1px', transform: 'translateX(-50%)' } };
  }
}

function getWindowPlacement(position: WindowPosition) {
  switch (position) {
    case 'Top wall':
      return { style: { left: '50%', top: '-1px', transform: 'translateX(-50%)', width: '34%' } };
    case 'Left wall':
      return { style: { left: '-1px', top: '50%', transform: 'translateY(-50%)', height: '36%' } };
    case 'Right wall':
      return { style: { right: '-1px', top: '50%', transform: 'translateY(-50%)', height: '36%' } };
    case 'Bottom wall':
      return { style: { left: '50%', bottom: '-1px', transform: 'translateX(-50%)', width: '34%' } };
    case 'Large floor-to-ceiling window':
      return { style: { right: '-1px', top: '16%', bottom: '16%', width: '14px' } };
    default:
      return { style: { left: '18%', top: '-1px', width: '28%' } };
  }
}

export default function Page() {
  const [formState, setFormState] = useState(defaultFormState);
  const [audioFileName, setAudioFileName] = useState('');
  const [resultsVisible, setResultsVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [backendConnected, setBackendConnected] = useState<boolean | null>(null);
  const [backendResponse, setBackendResponse] = useState<BackendResponse | null>(null);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [generatedImageBase64, setGeneratedImageBase64] = useState<string | null>(null);
  const [generatedImageError, setGeneratedImageError] = useState<string | null>(null);
  const [studioBusy, setStudioBusy] = useState(false);
  const studioRef = useRef<StudioHandle>(null);
  const [showPromptDetails, setShowPromptDetails] = useState(false);
  const cadSvgRef = useRef<SVGSVGElement>(null);

  const selectedSizeLabel = useMemo(() => getSelectedSizeLabel(formState), [formState]);

  // Call the backend API endpoint
  async function callBackendAPI(): Promise<BackendResponse | null> {
    try {
      const payload: BackendRequest = {
        customerName: formState.customerName,
        phoneNumber: formState.phoneNumber,
        communityName: formState.communityName,
        roomType: formState.roomType,
        roomSize: formState.roomSize === 'Custom size' ? getCustomSizeLabel(formState.customWidth, formState.customLength) : formState.roomSize,
        roomShape: formState.roomShape,
        doorPosition: formState.doorPosition,
        windowPosition: formState.windowPosition,
        customerDescription: formState.customerDescription,
        floorplan_style: formState.floorplan_style,
        uploaded_image_base64: formState.uploadedImageBase64,
        uploaded_image_mime_type: formState.uploadedImageMimeType,
        image_reference_mode: formState.imageReferenceMode,
        detail_options: formState.detailOptionsSelected.length > 0 ? formState.detailOptionsSelected : undefined,
      };


      const response = await apiFetch('/full-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const error = await response.text();
        const errorMessage = `Backend error: ${error || response.statusText}`;
        setErrorMessage(errorMessage);
        setBackendConnected(false);
        return null;
      }

      const data: BackendResponse = await response.json();
      if (data.used_mock || data.debug_error) throw new Error(data.debug_error || '模型未成功生成，请重试。');
      setBackendConnected(true);
      setErrorMessage(null);
      return data;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setBackendConnected(false);
      setErrorMessage(`Error: ${message}`);
      return null;
    }
  }

  // Generate image from the floorplan_prompt
  async function generateImage() {
    if (!backendResponse?.floorplan_prompt) {
      setGeneratedImageError('No floorplan prompt available');
      return;
    }

    setIsGeneratingImage(true);
    setGeneratedImageError(null);
    setGeneratedImageBase64(null);

    try {
      const imagePayload = {
        reference_image_base64: formState.uploadedImageBase64,
        reference_image_mime_type: formState.uploadedImageMimeType,
        floorplan_prompt: backendResponse.floorplan_prompt,
        floorplan_style: formState.floorplan_style,
        room_type: formState.roomType,
        room_size: formState.roomSize === 'Custom size' ? getCustomSizeLabel(formState.customWidth, formState.customLength) : formState.roomSize,
      };

      const response = await apiFetch('/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(imagePayload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        const errorMsg = `Image generation error: ${errorText || response.statusText}`;
        setGeneratedImageError(errorMsg);
        return;
      }

      const data = await response.json();

      if (data.image_base64) {
        setGeneratedImageBase64(data.image_base64);
        await studioRef.current?.importImage({image: data.image_base64, title: `${formState.communityName || '房间设计'} · ${roomTypeDisplay[formState.roomType]}`, context: backendResponse.floorplan_prompt}, false);
      } else if (data.debug_error) {
        setGeneratedImageError(data.debug_error);
      } else {
        setGeneratedImageError('Image generation returned no image and no error message');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setGeneratedImageError(message);
    } finally {
      setIsGeneratingImage(false);
    }
  }

  function downloadImageAsPng(base64: string | null) {
    if (!base64) return;
    try {
      const link = document.createElement('a');
      link.href = `data:image/png;base64,${base64}`;
      link.download = 'tianda-ai-floorplan.png';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (e) {
      console.error('Download failed', e);
    }
  }

  // Download CAD preview SVG
  function downloadCadAsSvg(svgElement: SVGSVGElement | null) {
    if (!svgElement) return;
    try {
      const svgString = new XMLSerializer().serializeToString(svgElement);
      const blob = new Blob([svgString], { type: 'image/svg+xml' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'tianda-cad-style-floorplan.svg';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(link.href);
    } catch (e) {
      console.error('SVG download failed', e);
    }
  }

  // Download CAD preview as PNG (convert SVG to PNG using canvas)
  function downloadCadAsPng(svgElement: SVGSVGElement | null) {
    if (!svgElement) return;
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const svgString = new XMLSerializer().serializeToString(svgElement);
      const img = new Image();
      const blob = new Blob([svgString], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);

      img.onerror = () => setErrorMessage('图片无法读取，请上传有效的 PNG、JPEG 或 WebP 文件。');
      img.onload = () => {
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        
        canvas.toBlob((blob) => {
          if (!blob) return;
          const link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = 'tianda-cad-style-floorplan.png';
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(link.href);
        }, 'image/png');
        
        URL.revokeObjectURL(url);
      };

      img.src = url;
    } catch (e) {
      console.error('PNG download failed', e);
    }
  }

  function updateField<K extends keyof typeof defaultFormState>(field: K, value: (typeof defaultFormState)[K]) {
    setResultsVisible(false);
    setBackendResponse(null);
    setGeneratedImageBase64(null);
    setFormState((current) => ({ ...current, [field]: value }));
  }

  function getInputBasisLabel(description: string, hasImage: boolean) {
    const hasText = description.trim().length > 0;
    if (hasText && hasImage) {
      return '文字描述 + 上传参考图';
    }
    if (hasText) {
      return '文字描述';
    }
    if (hasImage) {
      return '上传参考图';
    }
    return '未提供';
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hasText = formState.customerDescription.trim().length > 0;
    const hasImage = Boolean(formState.uploadedImageBase64);
    if (!hasText && !hasImage) {
      setErrorMessage('请填写客户描述，或上传户型图 / CAD截图 / 草图。');
      setResultsVisible(false);
      return;
    }

    if (formState.roomSize === 'Custom size' && [formState.customWidth, formState.customLength].some(v => !Number.isFinite(Number(v)) || Number(v) <= 0 || Number(v) > 100)) {
      setErrorMessage('请输入大于 0 且不超过 100 米的房间尺寸。');
      return;
    }
    setResultsVisible(false);
    setIsLoading(true);
    setErrorMessage(null);
    setBackendResponse(null);
    setGeneratedImageBase64(null);
    setGeneratedImageError(null);

    // Try to call the backend
    const response = await callBackendAPI();

    // Store the response if successful, otherwise will use mock
    if (response !== null) {
      setBackendResponse(response);
      setBackendConnected(true);
    } else {
      setBackendConnected(false);
    }

    setIsLoading(false);
    setResultsVisible(response !== null);
  }

  function handleAudioUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setAudioFileName(file?.name ?? '');
  }

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    
    // Check file size (limit to 5MB)
    const maxSizeMB = 5;
    if (file.size > maxSizeMB * 1024 * 1024) {
      alert(`图片大小超过 ${maxSizeMB}MB，请压缩后重新上传。`);
      return;
    }
    
    // Check file type
    const acceptedTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!acceptedTypes.includes(file.type)) {
      alert('仅支持 PNG、JPG、JPEG、WebP 格式的图片。');
      return;
    }
    
    // Read file and compress
    const reader = new FileReader();
    reader.onload = (e) => {
      const canvas = document.createElement('canvas');
      const img = new Image();
      
      img.onerror = () => setErrorMessage('图片无法读取，请上传有效的 PNG、JPEG 或 WebP 文件。');
      img.onload = () => {
        // Preserve diagram details while bounding both dimensions.
        const maxWidth = 2048;
        let width = img.width;
        let height = img.height;
        
        const scale = Math.min(1, maxWidth / width, maxWidth / height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
        
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        
        // Convert to base64 with quality reduction
        canvas.toBlob((blob) => {
          if (!blob || blob.size > 10 * 1024 * 1024) {
            setErrorMessage('图片转换失败或过大，请压缩后重新上传。');
            return;
          }
          const compressedReader = new FileReader();
          compressedReader.onload = (ev) => {
            const base64Data = (ev.target?.result as string)?.split(',')[1];
            if (base64Data) {
              updateField('uploadedImageBase64', base64Data);
              updateField('uploadedImageMimeType', blob.type);
            }
          };
          compressedReader.readAsDataURL(blob);
        }, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.92);
      };
      
      if (typeof e.target?.result === 'string') {
        img.src = e.target.result;
      }
    };
    reader.readAsDataURL(file);
  }

  function toggleDetailOption(optionValue: string) {
    setResultsVisible(false);
    setBackendResponse(null);
    setFormState((current) => {
      const newOptions = current.detailOptionsSelected.includes(optionValue)
        ? current.detailOptionsSelected.filter((o) => o !== optionValue)
        : [...current.detailOptionsSelected, optionValue];
      return { ...current, detailOptionsSelected: newOptions };
    });
  }

  const isCustomSize = formState.roomSize === 'Custom size';
  const roomBoundaryClass = formState.roomShape === 'Square' ? 'aspect-square' : 'aspect-[4/3]';
  const roomClipPath =
    formState.roomShape === 'L-shaped'
      ? 'polygon(0% 0%, 100% 0%, 100% 72%, 70% 72%, 70% 100%, 0% 100%)'
      : undefined;

  return (
    <main className="min-h-screen px-4 py-6 text-ink-900 sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        <header className="overflow-hidden rounded-[28px] border border-slate-200/80 bg-white/85 p-6 shadow-soft backdrop-blur sm:p-8">
          <div className="max-w-3xl">
            <p className="mb-3 inline-flex rounded-full border border-accent-100 bg-accent-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.22em] text-accent-600">
              Tianda AI 设计前置助手
            </p>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-ink-900 sm:text-4xl lg:text-5xl">
              天达 AI 设计前置助手
            </h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-ink-700 sm:text-lg">
              将客户的模糊想法快速整理成前期沟通用的俯视布局概念图
            </p>
          </div>
        </header>
        <ImageStudio ref={studioRef} externalBusy={isLoading || isGeneratingImage} onBusy={setStudioBusy} />
        <DesktopSettings disabled={isLoading || isGeneratingImage || studioBusy} />

        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          <section className="rounded-[28px] border border-slate-200/80 bg-white p-6 shadow-soft sm:p-8">
            <form onSubmit={handleSubmit}><fieldset className="space-y-6" disabled={isLoading || isGeneratingImage || studioBusy}>
              <div>
                <h2 className="font-display text-2xl font-semibold text-ink-900">项目信息</h2>
                <p className="mt-2 text-sm leading-6 text-ink-500">
                  请输入房间基本信息，生成前期概念方案。
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="客户姓名">
                  <input
                    className="input"
                    value={formState.customerName}
                    onChange={(event) => updateField('customerName', event.target.value)}
                    placeholder="客户姓名"
                  />
                </Field>
                <Field label="电话号码">
                  <input
                    className="input"
                    value={formState.phoneNumber}
                    onChange={(event) => updateField('phoneNumber', event.target.value)}
                    placeholder="电话号码"
                  />
                </Field>
                <Field label="小区 / 楼盘名称">
                  <input
                    className="input"
                    value={formState.communityName}
                    onChange={(event) => updateField('communityName', event.target.value)}
                    placeholder="小区 / 楼盘名称"
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="房间类型">
                  <select
                    className="input"
                    value={formState.roomType}
                    onChange={(event) => updateField('roomType', event.target.value as RoomType)}
                  >
                    {roomTypeOptions.map((option) => (
                      <option key={option} value={option}>
                        {roomTypeDisplay[option]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="房间尺寸">
                  <select
                    className="input"
                    value={formState.roomSize}
                    onChange={(event) => updateField('roomSize', event.target.value as RoomSize)}
                  >
                    {roomSizeOptions.map((option) => (
                      <option key={option} value={option}>
                        {roomSizeDisplay[option]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              {isCustomSize ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="房间宽度（米）">
                    <input
                      className="input"
                      inputMode="decimal"
                      value={formState.customWidth}
                      onChange={(event) => updateField('customWidth', event.target.value)}
                      placeholder="宽度"
                    />
                  </Field>
                  <Field label="房间长度（米）">
                    <input
                      className="input"
                      inputMode="decimal"
                      value={formState.customLength}
                      onChange={(event) => updateField('customLength', event.target.value)}
                      placeholder="长度"
                    />
                  </Field>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="房间形状">
                  <select
                    className="input"
                    value={formState.roomShape}
                    onChange={(event) => updateField('roomShape', event.target.value as RoomShape)}
                  >
                    {roomShapeOptions.map((option) => (
                      <option key={option} value={option}>
                        {roomShapeDisplay[option]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="房门位置">
                  <select
                    className="input"
                    value={formState.doorPosition}
                    onChange={(event) => updateField('doorPosition', event.target.value as DoorPosition)}
                  >
                    {doorPositionOptions.map((option) => (
                      <option key={option} value={option}>
                        {doorPositionDisplay[option]}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="窗户位置" className="sm:col-span-2">
                  <select
                    className="input"
                    value={formState.windowPosition}
                    onChange={(event) => updateField('windowPosition', event.target.value as WindowPosition)}
                  >
                    {windowPositionOptions.map((option) => (
                      <option key={option} value={option}>
                        {windowPositionDisplay[option]}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="俯视图风格" className="sm:col-span-2">
                  <select
                    className="input"
                    value={formState.floorplan_style}
                    onChange={(event) => updateField('floorplan_style', event.target.value as FloorplanStyle)}
                  >
                    {floorplanStyleOptions.map((option) => (
                      <option key={option} value={option}>
                        {floorplanStyleDisplay[option]}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>

              <section className="space-y-4 rounded-[24px] border border-slate-200 bg-slate-50 p-4 sm:p-5">
                <h3 className="font-display text-xl font-semibold text-ink-900">客户描述</h3>
                <textarea
                  className="input min-h-44 resize-y"
                  value={formState.customerDescription}
                  onChange={(event) => updateField('customerDescription', event.target.value)}
                  placeholder="例如：我希望卧室明亮宽敞，有大窗户，窗边可以放书桌，需要足够的衣柜收纳，整体是温暖的现代风格……"
                />

                <div>
                  <label className="mb-2 block text-sm font-medium text-ink-700">上传客户录音</label>
                  <label className="flex cursor-pointer flex-col gap-3 rounded-[20px] border border-dashed border-slate-300 bg-white p-5 text-sm text-ink-700 transition hover:border-accent-200 hover:bg-accent-50/40">
                    <span className="font-medium text-ink-900">选择音频文件</span>
                    <span>上传客户录音以便未来进行转录支持。</span>
                    <input className="sr-only" type="file" accept="audio/*" onChange={handleAudioUpload} />
                  </label>
                  {audioFileName ? <p className="mt-2 text-sm text-ink-500">已选择文件：{audioFileName}</p> : null}
                </div>
              </section>

              <section className="space-y-4 rounded-[24px] border border-slate-200 bg-slate-50 p-4 sm:p-5">
                <h3 className="font-display text-xl font-semibold text-ink-900">上传户型图 / CAD截图 / 草图</h3>
                <p className="text-sm text-ink-600">可上传户型图、CAD截图、量房草图或客户提供的平面截图，AI 将结合文字需求进行理解和优化。</p>
                
                <div>
                  <label className="flex cursor-pointer flex-col gap-3 rounded-[20px] border border-dashed border-slate-300 bg-white p-5 text-sm text-ink-700 transition hover:border-accent-200 hover:bg-accent-50/40">
                    <span className="font-medium text-ink-900">选择图片文件</span>
                    <span>支持 PNG、JPG、JPEG、WebP 格式（建议不超过 5MB）</span>
                    <input className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImageUpload} />
                  </label>
                  {formState.uploadedImageBase64 ? (
                    <div className="mt-3 space-y-2">
                      <p className="text-sm text-ink-700 font-medium">已上传参考图片预览：</p>
                      <img 
                        src={`data:${formState.uploadedImageMimeType};base64,${formState.uploadedImageBase64}`} 
                        alt="参考图片"
                        className="max-h-40 w-full rounded-[12px] border border-slate-200 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          updateField('uploadedImageBase64', null);
                          updateField('uploadedImageMimeType', null);
                        }}
                        className="text-xs text-accent-600 hover:text-accent-700 underline"
                      >
                        删除图片
                      </button>
                    </div>
                  ) : null}
                </div>

                {formState.uploadedImageBase64 ? (
                  <div>
                    <Field label="上传图片处理方式">
                      <select
                        className="input"
                        value={formState.imageReferenceMode}
                        onChange={(event) => updateField('imageReferenceMode', event.target.value)}
                      >
                        {imageReferenceModes.map((mode) => (
                          <option key={mode.value} value={mode.value}>
                            {mode.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                ) : null}
              </section>

              <section className="space-y-4 rounded-[24px] border border-slate-200 bg-slate-50 p-4 sm:p-5">
                <h3 className="font-display text-xl font-semibold text-ink-900">细节修改选项</h3>
                <p className="text-sm text-ink-600">选择需要强调的设计方向：</p>
                
                <div className="grid gap-3 sm:grid-cols-2">
                  {detailOptions.map((option) => (
                    <label key={option.value} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formState.detailOptionsSelected.includes(option.value)}
                        onChange={() => toggleDetailOption(option.value)}
                        className="rounded"
                      />
                      <span className="text-sm text-ink-700">{option.label}</span>
                    </label>
                  ))}
                </div>
              </section>

              <button
                disabled={isLoading}
                className="inline-flex w-full items-center justify-center rounded-full bg-ink-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-accent-600 focus:ring-offset-2"
                type="submit"
              >
                {isLoading ? (
                  <>
                    <span className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    正在生成……
                  </>
                ) : (
                  '生成俯视布局概念图'
                )}
              </button>
            </fieldset></form>
          </section>

          <section className="space-y-6">
            <div className="rounded-[28px] border border-slate-200/80 bg-white p-6 shadow-soft sm:p-8">
              <h2 className="font-display text-2xl font-semibold text-ink-900">生成结果</h2>
              <p className="mt-2 text-sm leading-6 text-ink-500">
                生成后可查看设计概要、布局建议与图片预览。图片按需手动生成。
              </p>
            </div>

            {isLoading ? (
              <div className="rounded-[28px] border border-slate-200/80 bg-white p-8 shadow-soft">
                <div className="flex flex-col items-center justify-center gap-4 py-12">
                  <div className="inline-flex h-12 w-12 animate-spin rounded-full border-4 border-slate-200 border-t-accent-600" />
                  <p className="text-sm font-medium text-ink-700">正在生成布局概念……</p>
                </div>
              </div>
            ) : errorMessage ? (
              <div className="rounded-[24px] border border-red-200 bg-red-50 px-5 py-4 text-sm leading-6 text-red-950">
                <p className="font-semibold">生成出错</p>
                <p className="mt-1">{errorMessage}</p>
              </div>
            ) : resultsVisible ? (
              <>
                {backendConnected === true ? (
                  <div className="rounded-[24px] border border-green-200 bg-green-50 px-5 py-4 text-sm leading-6 text-green-950">
                    AI 方案已生成。布局概念图需核对实际尺寸和门窗位置。
                  </div>
                ) : backendConnected === false ? (
                  <div className="rounded-[24px] border border-blue-200 bg-blue-50 px-5 py-4 text-sm leading-6 text-blue-950">
                    服务连接失败，请检查设置后重试。
                  </div>
                ) : null}


                {formState.uploadedImageBase64 && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Card title="原始参考图">
                      <img 
                        src={`data:${formState.uploadedImageMimeType};base64,${formState.uploadedImageBase64}`}
                        alt="原始参考图"
                        className="w-full rounded-[12px] border border-slate-200 object-cover max-h-48"
                      />
                    </Card>
                    {backendResponse?.image_reference_summary_zh && (
                      <Card title="AI 对原图的理解">
                        <p className="text-sm leading-6 text-ink-700">{backendResponse.image_reference_summary_zh}</p>
                      </Card>
                    )}
                  </div>
                )}

                <div className="rounded-[24px] border border-slate-200 bg-slate-50 px-5 py-4 text-sm text-ink-700">
                  <p className="font-semibold mb-2">当前俯视图风格：<span className="text-accent-600">{floorplanStyleDisplay[formState.floorplan_style]}</span></p>
                  <p className="text-xs text-ink-600">
                    生成依据：{backendResponse?.input_basis_zh || getInputBasisLabel(formState.customerDescription, Boolean(formState.uploadedImageBase64))}
                    {formState.uploadedImageBase64 ? `（${formState.imageReferenceMode}）` : ''}
                  </p>
                </div>
                <div className="grid gap-6 xl:grid-cols-2">
                  <Card title="提取的关键词">
                    <div className="flex flex-wrap gap-2">
                      {(backendResponse?.extracted_keywords || []).map((keyword) => (
                        <span
                          key={keyword}
                          className="rounded-full border border-accent-100 bg-accent-50 px-3 py-1 text-sm font-medium text-accent-600"
                        >
                          {keyword}
                        </span>
                      ))}
                    </div>
                  </Card>

                  <Card title="设计概要">
                    <p className="whitespace-pre-line text-sm leading-7 text-ink-700">{backendResponse?.design_brief_zh || designBrief}</p>
                  </Card>

                  <Card title="AI 出图提示词">
                    <div className="space-y-3">
                      <p className="text-sm text-ink-700">已生成用于 AI 出图的布局提示词。</p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => setShowPromptDetails((s) => !s)}
                          className="rounded-[10px] border border-slate-200 bg-white px-3 py-1 text-sm font-medium hover:shadow-sm"
                        >
                          {showPromptDetails ? '隐藏详细提示词' : '查看详细提示词'}
                        </button>
                        {formState.floorplan_style !== 'cad_like' && (
                          <button
                            onClick={generateImage}
                            disabled={isGeneratingImage || studioBusy || !backendResponse?.floorplan_prompt}
                            className="ml-auto rounded-[10px] bg-accent-600 px-3 py-1 text-sm font-semibold text-white hover:bg-accent-700 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            {isGeneratingImage ? '正在生成 AI 俯视图……' : '生成 AI 俯视图'}
                          </button>
                        )}
                        {formState.floorplan_style === 'cad_like' && (
                          <span className="ml-auto text-xs text-ink-500 py-1">✓ CAD 风格已自动生成</span>
                        )}
                      </div>
                      {showPromptDetails && (
                        <pre className="mt-3 max-h-48 overflow-auto rounded-md border border-slate-200 bg-black/5 p-3 text-xs text-ink-700 whitespace-pre-wrap break-words">
                          {backendResponse?.floorplan_prompt || layoutPrompt}
                        </pre>
                      )}
                      <p className="text-xs text-ink-500">图片生成会消耗 API 额度，请确认后再生成。</p>
                    </div>
                  </Card>

                  <Card title={formState.floorplan_style === 'cad_like' ? 'CAD 风格平面参考图' : 'AI 俯视图预览'}>
                    <div className="space-y-4">
                      {formState.floorplan_style === 'cad_like' && backendResponse?.cad_layout_json ? (
                        // CAD style preview
                        <div className="space-y-3">
                          <div className="rounded-[20px] border border-slate-200 bg-white p-5">
                            <CadFloorPlanPreview 
                              layoutData={backendResponse.cad_layout_json}
                              width={700}
                              height={500}
                              title='CAD 风格平面参考图'
                            />
                            <div className="mt-4 flex gap-2 justify-center">
                              <button
                                onClick={() => {
                                  const svg = document.querySelector('svg');
                                  if (svg) downloadCadAsSvg(svg as SVGSVGElement);
                                }}
                                className="rounded-[10px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium hover:shadow-md"
                              >
                                下载 SVG
                              </button>
                              <button
                                onClick={() => {
                                  const svg = document.querySelector('svg');
                                  if (svg) downloadCadAsPng(svg as SVGSVGElement);
                                }}
                                className="rounded-[10px] bg-accent-600 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-700"
                              >
                                下载 PNG
                              </button>
                            </div>
                          </div>
                          <div className="rounded-[12px] border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
                            <p className="font-medium mb-1">ℹ️ 关于 CAD 参考图</p>
                            <p>此图为 AI 生成的 CAD 风格参考图，采用确定性矢量渲染，不调用图像模型。用于前期设计沟通，不作为施工图使用。</p>
                          </div>
                        </div>
                      ) : (
                        // Regular image preview
                        <div className="rounded-[20px] border border-slate-200 bg-slate-50 p-5">
                        {generatedImageBase64 ? (
                          <div className="flex flex-col items-center gap-3">
                            <div className="w-full max-w-[780px]">
                              <img
                                src={`data:image/png;base64,${generatedImageBase64}`}
                                alt="AI 俯视图"
                                style={{ objectFit: 'contain' }}
                                className="w-full h-auto max-h-[480px] rounded-[16px] border border-slate-200 shadow-soft"
                              />
                            </div>
                            <div className="flex gap-3">
                              <button
                                disabled={studioBusy}
                                onClick={() => void studioRef.current?.importImage({image: generatedImageBase64, title: `${formState.communityName || '房间设计'} · ${roomTypeDisplay[formState.roomType]}`, context: backendResponse?.floorplan_prompt})}
                                className="rounded-[10px] border border-slate-200 bg-white px-4 py-2 text-sm font-medium hover:shadow-md"
                              >
                                放大查看 / 标注修改
                              </button>
                              <button
                                onClick={() => downloadImageAsPng(generatedImageBase64)}
                                className="rounded-[10px] bg-accent-600 px-4 py-2 text-sm font-semibold text-white hover:bg-accent-700"
                              >
                                下载图片
                              </button>
                            </div>
                            <p className="mt-2 text-xs text-ink-500">此图为 AI 生成的前期沟通概念图，不作为施工图使用。</p>
                          </div>
                        ) : generatedImageError ? (
                          <p className="text-sm leading-6 text-red-700">图片生成失败：{generatedImageError}</p>
                        ) : backendResponse?.floorplan_prompt ? (
                          <p className="text-sm leading-6 text-ink-600">当前已生成布局提示词。点击“生成 AI 俯视图”后，将根据提示词生成高级俯视布局图。</p>
                        ) : (
                          <p className="text-sm leading-6 text-ink-600">请先生成文本方案，再点击“生成 AI 俯视图”生成高级俯视布局图。</p>
                        )}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2 text-xs text-ink-500">
                        <Tag>{roomTypeDisplay[formState.roomType]}</Tag>
                        <Tag>{selectedSizeLabel}</Tag>
                      </div>

                    </div>
                  </Card>

                </div>
              </>
            ) : (
              <div className="rounded-[28px] border border-dashed border-slate-300 bg-white/75 p-6 text-sm leading-6 text-ink-500 shadow-soft">
                点击"生成俯视布局概念图"按钮，即可显示提取的关键词、设计概要、生成提示词和 AI 俯视图预览。
              </div>
            )}

            <div className="rounded-[24px] border border-amber-200 bg-amber-50 px-5 py-4 text-sm leading-6 text-amber-950">
              此 AI 生成的布局图仅为前期沟通概念方案，不是施工图，必须由专业设计师进一步审核。
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className ?? ''}`}>
      <span className="mb-2 block text-sm font-medium text-ink-700">{label}</span>
      {children}
    </label>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <article className="rounded-[28px] border border-slate-200/80 bg-white p-5 shadow-soft sm:p-6">
      <h3 className="font-display text-xl font-semibold text-ink-900">{title}</h3>
      <div className="mt-4">{children}</div>
    </article>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full border border-slate-200 bg-white px-3 py-1">{children}</span>;
}

function FurnitureBlock({
  label,
  className,
  tone,
}: {
  label: string;
  className: string;
  tone: 'bed' | 'wardrobe' | 'desk';
}) {
  const toneClasses =
    tone === 'bed'
      ? 'border-slate-500 bg-slate-200 text-slate-800'
      : tone === 'wardrobe'
      ? 'border-emerald-700/40 bg-emerald-100 text-emerald-900'
      : 'border-slate-400 bg-stone-100 text-stone-900';

  return (
    <div className={`flex items-center justify-center rounded-2xl border px-3 text-center text-[11px] font-semibold shadow-sm ${toneClasses} ${className}`}>
      {label}
    </div>
  );
}
