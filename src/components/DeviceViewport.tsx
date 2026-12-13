import { Volume2, AlertTriangle, Crosshair } from 'lucide-react';
import type { AltoActionPlan, UiNodeSummary } from '../types/alto';
import { VIVO_T3X_SPECS, assessCoordinateSafety } from '../utils/altoEngine';

interface DeviceViewportProps {
  currentAppPackage: string;
  focusedActivity: string;
  uiNodes: UiNodeSummary[];
  actionPlan: AltoActionPlan | null;
  selectedNodeId: string | null;
  onSelectNode: (node: UiNodeSummary) => void;
  activeStepIndex: number | null;
}

export function DeviceViewport({
  currentAppPackage,
  focusedActivity,
  uiNodes,
  actionPlan,
  selectedNodeId,
  onSelectNode,
  activeStepIndex,
}: DeviceViewportProps) {
  const toPctX = (x: number) => `${(x / VIVO_T3X_SPECS.width) * 100}%`;
  const toPctY = (y: number) => `${(y / VIVO_T3X_SPECS.height) * 100}%`;

  const steps = actionPlan?.action_sequence ?? [];

  return (
    <div className="flex flex-col items-center">
      <div className="w-full max-w-[300px] space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="font-medium text-slate-700">Vivo T3x 5G</span>
          <span className="font-mono tabular-nums">1080 × 2408 px</span>
        </div>

        <div
          data-testid="vivo-viewport"
          className="relative w-full bg-slate-900 rounded-[24px] p-2 border border-slate-300 shadow-sm"
        >
          <div
            className="relative w-full bg-white rounded-[18px] overflow-hidden border border-slate-200"
            style={{ aspectRatio: '1080 / 2408' }}
          >
            {/* Top Status Bar & Hole Punch Safe Inset (Y: 0 - 110) */}
            <div
              className="absolute inset-x-0 top-0 bg-amber-50/90 border-b border-amber-200 flex items-center justify-between px-3 text-[10px] font-mono text-amber-800 pointer-events-none z-10"
              style={{ height: toPctY(VIVO_T3X_SPECS.topInsetMaxY) }}
            >
              <span>Inset 0–110</span>
              <span className="w-2.5 h-2.5 rounded-full bg-slate-900" aria-hidden="true" />
              <span>5G</span>
            </div>

            {/* Active App Watermark Header only when UI tree is empty */}
            {uiNodes.length === 0 && (
              <div
                className="absolute inset-x-0 px-3 py-1.5 flex flex-col gap-0.5 pointer-events-none"
                style={{ top: toPctY(120) }}
              >
                <span className="text-[10px] font-mono text-slate-400 truncate">{currentAppPackage}</span>
                <span className="text-[10px] text-slate-400 truncate">{focusedActivity}</span>
              </div>
            )}

            {/* Accessibility UI Tree Nodes */}
            {uiNodes.map((node) => {
              const leftPct = (node.bounds.left / VIVO_T3X_SPECS.width) * 100;
              const topPct = (node.bounds.top / VIVO_T3X_SPECS.height) * 100;
              const widthPct = ((node.bounds.right - node.bounds.left) / VIVO_T3X_SPECS.width) * 100;
              const heightPct = ((node.bounds.bottom - node.bounds.top) / VIVO_T3X_SPECS.height) * 100;
              const isSelected = selectedNodeId === node.id;

              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onSelectNode(node)}
                  title={`${node.text ?? node.content_desc ?? node.id} (${node.center.x}, ${node.center.y})`}
                  aria-label={`Inspect UI node ${node.text ?? node.content_desc ?? node.id}`}
                  className={`absolute text-left transition-colors cursor-pointer overflow-hidden rounded-sm ${
                    isSelected
                      ? 'bg-blue-600/15 border-2 border-blue-600 z-20'
                      : node.clickable
                        ? 'bg-slate-100/80 border border-slate-300 hover:border-blue-500 z-10'
                        : 'bg-slate-50/50 border border-dashed border-slate-200 z-10'
                  }`}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${Math.max(widthPct, 4)}%`,
                    height: `${Math.max(heightPct, 2)}%`,
                  }}
                >
                  <span className="block px-1 py-0.5 text-[9px] leading-tight text-slate-700 truncate font-medium">
                    {node.text ?? node.content_desc ?? node.id.split('/').pop()}
                  </span>
                </button>
              );
            })}

            {/* Swipe Paths SVG Overlay */}
            <svg
              viewBox={`0 0 ${VIVO_T3X_SPECS.width} ${VIVO_T3X_SPECS.height}`}
              className="absolute inset-0 w-full h-full pointer-events-none z-30"
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="alto-arrow"
                  markerWidth="24"
                  markerHeight="24"
                  refX="18"
                  refY="12"
                  orient="auto"
                >
                  <path d="M2,4 L20,12 L2,20 Z" fill="#2563EB" />
                </marker>
              </defs>
              {steps.map((step, idx) => {
                if (!step.swipe_path) return null;
                const { start, end } = step.swipe_path;
                const emphasized = activeStepIndex === idx || activeStepIndex === null;
                return (
                  <line
                    key={`swipe-${step.step}-${idx}`}
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                    stroke="#2563EB"
                    strokeWidth={emphasized ? 14 : 8}
                    strokeDasharray="24 14"
                    markerEnd="url(#alto-arrow)"
                    opacity={emphasized ? 0.95 : 0.45}
                  />
                );
              })}
            </svg>

            {/* Tap / Press Coordinate Pins */}
            {steps.map((step, idx) => {
              if (!step.coordinates) return null;
              const safety = assessCoordinateSafety(step.coordinates);
              const emphasized = activeStepIndex === idx || activeStepIndex === null;
              const isActive = activeStepIndex === idx;
              return (
                <div
                  key={`pin-${step.step}-${idx}`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-none transition-opacity ${
                    emphasized ? 'opacity-100' : 'opacity-45'
                  }`}
                  style={{
                    left: toPctX(step.coordinates.x),
                    top: toPctY(step.coordinates.y),
                  }}
                >
                  {isActive && (
                    <span
                      className="absolute inset-0 -m-1.5 rounded-full bg-blue-500/45 animate-ping"
                      aria-hidden="true"
                    />
                  )}
                  <div
                    className={`relative w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-mono font-bold text-white border-2 border-white shadow-sm ${
                      safety.isSafeContentZone ? 'bg-blue-600' : 'bg-amber-600'
                    }`}
                  >
                    {step.step}
                  </div>
                </div>
              );
            })}

            {/* Bottom Navigation Safe Inset (Y: 2280 - 2408) */}
            <div
              className="absolute inset-x-0 bottom-0 bg-amber-50/90 border-t border-amber-200 flex items-center justify-center text-[10px] font-mono text-amber-800 pointer-events-none z-10"
              style={{ height: `${((VIVO_T3X_SPECS.height - VIVO_T3X_SPECS.bottomInsetMinY) / VIVO_T3X_SPECS.height) * 100}%` }}
            >
              Nav Inset 2280–2408
            </div>
          </div>
        </div>

        {/* Spoken HUD Preview Banner (positioned cleanly below screen bezel) */}
        {actionPlan?.spoken_response && (
          <div className="bg-slate-900 text-white rounded-lg px-3 py-2 flex items-start gap-2">
            <Volume2 className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="text-[11px] leading-snug">{actionPlan.spoken_response}</span>
          </div>
        )}

        <div className="flex items-center justify-between text-[11px] text-slate-500 px-1">
          <span className="inline-flex items-center gap-1">
            <Crosshair className="w-3 h-3 text-blue-600" aria-hidden="true" />
            Safe Y: 111–2279
          </span>
          <span className="inline-flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 text-amber-600" aria-hidden="true" />
            Insets shaded
          </span>
        </div>
      </div>
    </div>
  );
}
