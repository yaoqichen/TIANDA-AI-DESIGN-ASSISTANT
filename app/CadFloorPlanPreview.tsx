'use client';

import React, { useMemo } from 'react';

export interface CadLayoutItem {
  type: 'bed' | 'wardrobe' | 'desk' | 'sofa' | 'tv' | 'bathtub' | 'shower' | 'toilet' | 'vanity' | 'display_cabinet' | 'tea_area' | 'chair' | 'table' | 'cabinet' | 'shelf';
  label: string;
  x: number; // 0-100
  y: number; // 0-100
  w: number; // 0-100
  h: number; // 0-100
  rotation?: 0 | 90 | 180 | 270;
  against_wall?: boolean;
}

export interface CadLayoutData {
  room: {
    shape: 'rectangle' | 'L' | 'square';
    width_m?: number;
    length_m?: number;
    door_position?: string;
    window_position?: string;
  };
  items?: CadLayoutItem[];
  circulation?: Array<{
    from: string;
    to: string;
    path: Array<[number, number]>;
  }>;
}

interface CadFloorPlanPreviewProps {
  layoutData: CadLayoutData;
  width?: number;
  height?: number;
  title?: string;
}

const FURNITURE_SYMBOLS: Record<CadLayoutItem['type'], (x: number, y: number, w: number, h: number, rotation: number, label: string) => React.ReactNode> = {
  bed: (x, y, w, h, rotation, label) => (
    <g key={`bed-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      {/* Pillow */}
      <rect x={x + 2} y={y + 2} width={w - 4} height={h / 3} fill="none" stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  wardrobe: (x, y, w, h, rotation, label) => (
    <g key={`wardrobe-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="2" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      {/* Inner divisions */}
      <line x1={x + w/3} y1={y} x2={x + w/3} y2={y + h} stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <line x1={x + 2*w/3} y1={y} x2={x + 2*w/3} y2={y + h} stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  desk: (x, y, w, h, rotation, label) => (
    <g key={`desk-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  sofa: (x, y, w, h, rotation, label) => (
    <g key={`sofa-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      {/* Cushion divisions */}
      <line x1={x + w/3} y1={y} x2={x + w/3} y2={y + h} stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <line x1={x + 2*w/3} y1={y} x2={x + 2*w/3} y2={y + h} stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  tv: (x, y, w, h, rotation, label) => (
    <g key={`tv-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      {/* Screen representation */}
      <rect x={x + 2} y={y + 2} width={w - 4} height={h - 4} fill="none" stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  bathtub: (x, y, w, h, rotation, label) => (
    <g key={`bathtub-${x}-${y}`}>
      {/* Rounded rectangle for tub */}
      <ellipse cx={x + w/2} cy={y + h/2} rx={w/2 - 1} ry={h/2 - 1} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      {/* Inner water area */}
      <ellipse cx={x + w/2} cy={y + h/2} rx={w/2 - 2} ry={h/2 - 2} fill="none" stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  shower: (x, y, w, h, rotation, label) => (
    <g key={`shower-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      {/* Glass line diagonal */}
      <line x1={x} y1={y + h} x2={x + w} y2={y} stroke="#999" strokeWidth="1.2" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  toilet: (x, y, w, h, rotation, label) => (
    <g key={`toilet-${x}-${y}`}>
      {/* Toilet symbol: oval with small circle */}
      <ellipse cx={x + w/2} cy={y + h*0.6} rx={w/2 - 1} ry={h*0.5 - 1} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <circle cx={x + w/2} cy={y + h*0.25} r="2" fill="none" stroke="#333" strokeWidth="1" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  vanity: (x, y, w, h, rotation, label) => (
    <g key={`vanity-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      {/* Two basins */}
      <circle cx={x + w*0.33} cy={y + h/2} r="3" fill="none" stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <circle cx={x + w*0.67} cy={y + h/2} r="3" fill="none" stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  display_cabinet: (x, y, w, h, rotation, label) => (
    <g key={`display-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="2" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      {/* Grid pattern for display */}
      <line x1={x + w/2} y1={y} x2={x + w/2} y2={y + h} stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <line x1={x} y1={y + h/2} x2={x + w} y2={y + h/2} stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  tea_area: (x, y, w, h, rotation, label) => (
    <g key={`tea-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.2" strokeDasharray="3,2" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  chair: (x, y, w, h, rotation, label) => (
    <g key={`chair-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  table: (x, y, w, h, rotation, label) => (
    <g key={`table-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  cabinet: (x, y, w, h, rotation, label) => (
    <g key={`cabinet-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
  shelf: (x, y, w, h, rotation, label) => (
    <g key={`shelf-${x}-${y}`}>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#333" strokeWidth="1.5" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <line x1={x} y1={y + h/3} x2={x + w} y2={y + h/3} stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <line x1={x} y1={y + 2*h/3} x2={x + w} y2={y + 2*h/3} stroke="#333" strokeWidth="0.8" transform={`rotate(${rotation} ${x + w/2} ${y + h/2})`} />
      <text x={x + w/2} y={y + h + 8} textAnchor="middle" fontSize="7" fill="#333">{label}</text>
    </g>
  ),
};

export function CadFloorPlanPreview({
  layoutData,
  width = 800,
  height = 600,
  title = 'CAD 风格平面参考图',
}: CadFloorPlanPreviewProps) {
  const svgContent = useMemo(() => {
    const roomShape = layoutData.room.shape || 'rectangle';
    const doorPos = layoutData.room.door_position || 'Bottom right';
    const windowPos = layoutData.room.window_position || 'Top wall';
    const items = layoutData.items || [];

    // Padding
    const padding = 60;
    const contentWidth = width - 2 * padding;
    const contentHeight = height - 2 * padding;

    // Draw room boundary
    let roomPath = '';
    if (roomShape === 'L') {
      // L-shaped room
      roomPath = `M ${padding} ${padding} L ${padding + contentWidth * 0.7} ${padding} L ${padding + contentWidth * 0.7} ${padding + contentHeight * 0.7} L ${padding + contentWidth} ${padding + contentHeight * 0.7} L ${padding + contentWidth} ${padding + contentHeight} L ${padding} ${padding + contentHeight} Z`;
    } else if (roomShape === 'square') {
      const size = Math.min(contentWidth, contentHeight);
      roomPath = `M ${padding} ${padding} L ${padding + size} ${padding} L ${padding + size} ${padding + size} L ${padding} ${padding + size} Z`;
    } else {
      // Rectangle (default)
      roomPath = `M ${padding} ${padding} L ${padding + contentWidth} ${padding} L ${padding + contentWidth} ${padding + contentHeight} L ${padding} ${padding + contentHeight} Z`;
    }

    // Convert items to SVG
    const itemsElements = items.map((item) => {
      const itemX = padding + (item.x / 100) * contentWidth;
      const itemY = padding + (item.y / 100) * contentHeight;
      const itemW = (item.w / 100) * contentWidth;
      const itemH = (item.h / 100) * contentHeight;
      const rotation = item.rotation || 0;

      const renderer = FURNITURE_SYMBOLS[item.type];
      return renderer ? renderer(itemX, itemY, itemW, itemH, rotation, item.label) : null;
    });

    // Door representation
    let doorElement = null;
    if (doorPos === 'Bottom right') {
      const doorX = padding + contentWidth * 0.7;
      const doorY = padding + contentHeight;
      doorElement = (
        <g key="door">
          <line x1={doorX - 15} y1={doorY} x2={doorX + 15} y2={doorY} stroke="#666" strokeWidth="3" />
          {/* Door swing arc */}
          <path d={`M ${doorX} ${doorY} Q ${doorX - 20} ${doorY - 20} ${doorX - 20} ${doorY - 40}`} fill="none" stroke="#999" strokeWidth="1" strokeDasharray="2,2" />
        </g>
      );
    } else if (doorPos === 'Bottom left') {
      const doorX = padding + contentWidth * 0.3;
      const doorY = padding + contentHeight;
      doorElement = (
        <g key="door">
          <line x1={doorX - 15} y1={doorY} x2={doorX + 15} y2={doorY} stroke="#666" strokeWidth="3" />
          <path d={`M ${doorX} ${doorY} Q ${doorX + 20} ${doorY - 20} ${doorX + 20} ${doorY - 40}`} fill="none" stroke="#999" strokeWidth="1" strokeDasharray="2,2" />
        </g>
      );
    } else if (doorPos === 'Top left') {
      const doorX = padding + contentWidth * 0.3;
      const doorY = padding;
      doorElement = (
        <g key="door">
          <line x1={doorX - 15} y1={doorY} x2={doorX + 15} y2={doorY} stroke="#666" strokeWidth="3" />
          <path d={`M ${doorX} ${doorY} Q ${doorX + 20} ${doorY + 20} ${doorX + 20} ${doorY + 40}`} fill="none" stroke="#999" strokeWidth="1" strokeDasharray="2,2" />
        </g>
      );
    } else if (doorPos === 'Top right') {
      const doorX = padding + contentWidth * 0.7;
      const doorY = padding;
      doorElement = (
        <g key="door">
          <line x1={doorX - 15} y1={doorY} x2={doorX + 15} y2={doorY} stroke="#666" strokeWidth="3" />
          <path d={`M ${doorX} ${doorY} Q ${doorX - 20} ${doorY + 20} ${doorX - 20} ${doorY + 40}`} fill="none" stroke="#999" strokeWidth="1" strokeDasharray="2,2" />
        </g>
      );
    }

    // Window representation
    let windowElement = null;
    if (windowPos === 'Top wall') {
      const windowX = padding + contentWidth * 0.3;
      const windowY = padding - 10;
      const windowW = contentWidth * 0.4;
      windowElement = (
        <g key="window">
          <line x1={windowX} y1={windowY} x2={windowX + windowW} y2={windowY} stroke="#333" strokeWidth="2" />
          <line x1={windowX + 5} y1={windowY - 3} x2={windowX + 5} y2={windowY + 3} stroke="#333" strokeWidth="1" />
          <line x1={windowX + 10} y1={windowY - 3} x2={windowX + 10} y2={windowY + 3} stroke="#333" strokeWidth="1" />
          <line x1={windowX + 15} y1={windowY - 3} x2={windowX + 15} y2={windowY + 3} stroke="#333" strokeWidth="1" />
        </g>
      );
    } else if (windowPos === 'Left wall') {
      const windowY = padding + contentHeight * 0.3;
      const windowH = contentHeight * 0.4;
      windowElement = (
        <g key="window">
          <line x1={padding - 10} y1={windowY} x2={padding - 10} y2={windowY + windowH} stroke="#333" strokeWidth="2" />
          <line x1={padding - 13} y1={windowY + 5} x2={padding - 7} y2={windowY + 5} stroke="#333" strokeWidth="1" />
          <line x1={padding - 13} y1={windowY + 10} x2={padding - 7} y2={windowY + 10} stroke="#333" strokeWidth="1" />
        </g>
      );
    }

    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} xmlns="http://www.w3.org/2000/svg">
        <defs>
          <style>{`
            .room-boundary { fill: white; stroke: #333; stroke-width: 3; }
            .wall-thick { stroke: #333; stroke-width: 2; }
          `}</style>
        </defs>

        {/* Background */}
        <rect width={width} height={height} fill="white" />

        {/* Room boundary */}
        <path d={roomPath} className="room-boundary" />

        {/* Door */}
        {doorElement}

        {/* Window */}
        {windowElement}

        {/* Furniture */}
        {itemsElements}

        {/* Title and note */}
        <text x={width / 2} y={height - 20} textAnchor="middle" fontSize="10" fill="#666" fontStyle="italic">
          此图为 AI 生成的 CAD 风格参考图，不是施工图。
        </text>
      </svg>
    );
  }, [layoutData, width, height]);

  return (
    <div className="w-full">
      <div className="rounded-[20px] border border-slate-200 bg-slate-50 p-5">
        <div className="mb-4">
          <h3 className="font-semibold text-ink-900">{title}</h3>
        </div>
        <div className="flex flex-col items-center justify-center bg-white rounded-[12px] border border-slate-200 p-4">
          {svgContent}
        </div>
        <p className="mt-3 text-xs text-ink-500 text-center">此图为 AI 生成的 CAD 风格参考图，不是施工图。</p>
      </div>
    </div>
  );
}
