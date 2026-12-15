import React from 'react';
import { Camera, Download, Monitor, X } from 'lucide-react';
import type { CameraPreset, HamsterState, QualityTier, RenderDiagnostics } from '../types';

export type PreviewBackdrop = 'cream' | 'wallpaper';

interface DiagnosticsPanelProps {
  open: boolean;
  onClose: () => void;
  cameraPreset: CameraPreset;
  onSelectCameraPreset: (preset: CameraPreset) => void;
  currentState: HamsterState;
  onForcePoseState: (state: string) => void;
  qualityOverride: QualityTier | 'auto';
  onChangeQuality: (tier: QualityTier | 'auto') => void;
  backdrop: PreviewBackdrop;
  onChangeBackdrop: (backdrop: PreviewBackdrop) => void;
  diagnostics: RenderDiagnostics;
}

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'auto', label: 'Desktop Live' },
  { id: 'side', label: 'Side Profile' },
  { id: 'front', label: 'Front View' },
  { id: 'threeQuarter', label: '3/4 View' },
  { id: 'rear', label: 'Rear / Rump' },
  { id: 'orbit', label: 'Free Orbit' },
];

const POSE_BUTTONS: Array<{ id: string; label: string }> = [
  { id: 'idle', label: 'Idle Sit' },
  { id: 'walk', label: 'Walk Gait' },
  { id: 'zoomies', label: 'Run / Zoomies' },
  { id: 'eat', label: 'Eat Seed' },
  { id: 'groom', label: 'Groom Face' },
  { id: 'pet', label: 'Pet ^_^' },
  { id: 'sleep', label: 'Sleep Curl' },
  { id: 'pickup', label: 'Dangle' },
  { id: 'hide-edge', label: 'Peek Edge' },
];

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  open,
  onClose,
  cameraPreset,
  onSelectCameraPreset,
  currentState,
  onForcePoseState,
  qualityOverride,
  onChangeQuality,
  backdrop,
  onChangeBackdrop,
  diagnostics,
}) => {
  if (!open) return null;

  return (
    <aside className="fixed left-3 top-3 z-40 w-72 max-h-[calc(100vh-24px)] overflow-y-auto rounded-2xl bg-[#fffaf4]/92 backdrop-blur-lg shadow-2xl border border-amber-900/15 p-3.5 text-xs text-stone-800 space-y-3.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold text-stone-900">
          <Camera className="w-4 h-4 text-amber-700" />
          <span>Ponpon 3D Inspector</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md hover:bg-amber-900/10 cursor-pointer"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-900/60 mb-1.5">
          Camera Angle
        </div>
        <div className="grid grid-cols-3 gap-1">
          {CAMERA_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectCameraPreset(p.id)}
              className={`px-2 py-1.5 rounded-lg font-medium cursor-pointer transition ${
                cameraPreset === p.id
                  ? 'bg-amber-700 text-white'
                  : 'bg-amber-900/5 hover:bg-amber-900/15'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {cameraPreset !== 'auto' && (
          <p className="mt-1.5 text-[11px] text-amber-900/75">
            Drag anywhere on the canvas to orbit 360° around Ponpon.
          </p>
        )}
      </div>

      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-900/60 mb-1.5">
          Pose & Gait Verification ({currentState})
        </div>
        <div className="grid grid-cols-3 gap-1">
          {POSE_BUTTONS.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => onForcePoseState(b.id)}
              className={`px-2 py-1.5 rounded-lg font-medium cursor-pointer transition ${
                currentState === b.id
                  ? 'bg-stone-800 text-amber-100'
                  : 'bg-amber-900/5 hover:bg-amber-900/15'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-900/60 mb-1">
            Backdrop
          </div>
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => onChangeBackdrop('cream')}
              className={`flex-1 py-1 rounded-md font-medium cursor-pointer ${
                backdrop === 'cream' ? 'bg-amber-700 text-white' : 'bg-amber-900/5'
              }`}
            >
              Cream
            </button>
            <button
              type="button"
              onClick={() => onChangeBackdrop('wallpaper')}
              className={`flex-1 py-1 rounded-md font-medium cursor-pointer ${
                backdrop === 'wallpaper' ? 'bg-amber-700 text-white' : 'bg-amber-900/5'
              }`}
            >
              Desktop
            </button>
          </div>
        </div>

        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-900/60 mb-1">
            SDF Quality
          </div>
          <select
            value={qualityOverride}
            onChange={(e) => onChangeQuality(e.target.value as QualityTier | 'auto')}
            className="w-full py-1 px-1.5 rounded-md bg-amber-900/5 border border-amber-900/15 font-medium"
          >
            <option value="auto">Auto ({diagnostics.qualityTier})</option>
            <option value="high">High</option>
            <option value="balanced">Balanced</option>
            <option value="eco">Eco</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl bg-stone-900/5 p-2.5 space-y-1 text-[11px] text-stone-700">
        <div className="flex justify-between">
          <span>WebGL2</span>
          <span className="font-semibold">{diagnostics.webgl2Supported ? 'Active' : 'Canvas2D Fallback'}</span>
        </div>
        <div className="flex justify-between">
          <span>Frame Rate</span>
          <span className="font-semibold">
            {diagnostics.fps} FPS ({diagnostics.frameTimeMs} ms)
          </span>
        </div>
        <div className="flex justify-between">
          <span>Render DPR / Tier</span>
          <span className="font-semibold">
            {diagnostics.dpr}x / {diagnostics.qualityTier}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Shader Compile</span>
          <span className="font-semibold">{diagnostics.shaderCompileMs} ms</span>
        </div>
        <div className="truncate text-[10px] text-stone-500 pt-0.5" title={diagnostics.rendererName}>
          GPU: {diagnostics.rendererName}
        </div>
      </div>

      <a
        href="./ponpon-desktop-pet.zip"
        download="ponpon-desktop-pet.zip"
        className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-semibold transition shadow-sm"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Download Windows Electron ZIP</span>
      </a>

      <div className="flex items-start gap-1.5 text-[10px] text-stone-500 leading-snug">
        <Monitor className="w-3.5 h-3.5 mt-0.5 shrink-0" />
        <span>
          Tips: Click Ponpon to flinch, triple-click for zoomies, drag to dangle, rub cursor to pet,
          click house to drop a seed, right-click house for menu.
        </span>
      </div>
    </aside>
  );
};
