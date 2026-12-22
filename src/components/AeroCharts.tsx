import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdminOverrides,
  AeroMetrics,
  AircraftClassId,
  DesignParams,
  ParamKey,
  SecondOrderTF,
} from '../types/game';
import { AIRCRAFT_CLASSES, PARAM_META } from '../sim/aircraftCatalog';
import {
  clamp,
  computeAeroMetrics,
  evaluateBodePoint,
  evaluateStepResponse,
  sampleOptimizationSurface,
} from '../sim/flightDynamics';

const CYAN = '#26e8ff';
const LIME = '#9dff47';
const CORAL = '#ff4d79';
const AMBER = '#ffc845';

export type Chart2DMode = 'step' | 'polar' | 'cm' | 'splane';

interface Aero2DChartProps {
  classId: AircraftClassId;
  params: DesignParams;
  metrics: AeroMetrics;
  overrides?: Partial<AdminOverrides>;
}

export const Aero2DChart: React.FC<Aero2DChartProps> = ({
  classId,
  params,
  metrics,
  overrides,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<Chart2DMode>('step');

  const stockMetrics = useMemo(
    () => computeAeroMetrics(classId, AIRCRAFT_CLASSES[classId].defaultParams, overrides),
    [classId, overrides]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 168;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    // Background & subtle telemetry grid
    ctx.fillStyle = '#071220';
    ctx.fillRect(0, 0, w, h);

    const padL = 36;
    const padR = 14;
    const padT = 16;
    const padB = 24;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.strokeStyle = 'rgba(38, 232, 255, 0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gy = padT + (i / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(w - padR, gy);
      ctx.stroke();
    }
    for (let i = 0; i <= 5; i++) {
      const gx = padL + (i / 5) * plotW;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, h - padB);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(38, 232, 255, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, h - padB);
    ctx.lineTo(w - padR, h - padB);
    ctx.stroke();

    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#7fa3c4';

    if (mode === 'step') {
      const tMax = 6.0;
      const yMax = 2.0;
      const toX = (t: number) => padL + (t / tMax) * plotW;
      const toY = (val: number) => h - padB - (clamp(val, -0.2, yMax) / yMax) * plotH;

      // Reference ideal target line y=1.0
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, toY(1.0));
      ctx.lineTo(w - padR, toY(1.0));
      ctx.stroke();
      ctx.setLineDash([]);

      // Stock baseline trace (faint coral)
      drawStepCurve(ctx, stockMetrics.shortPeriod, tMax, toX, toY, 'rgba(255, 77, 121, 0.42)', 1.5, true);

      // Ideal target ζ=0.72 curve (subtle dashed lime)
      const idealTf: SecondOrderTF = {
        ...metrics.shortPeriod,
        gain: 1.0,
        wn: 2.2,
        zeta: 0.72,
        stable: true,
        a0: 4.84,
      };
      drawStepCurve(ctx, idealTf, tMax, toX, toY, 'rgba(157, 255, 71, 0.35)', 1.3, false, true);

      // Current active design curve (bright glowing cyan/lime/coral)
      const curColor =
        metrics.shortPeriod.status === 'OPTIMAL'
          ? LIME
          : metrics.shortPeriod.status === 'UNSTABLE'
            ? CORAL
            : CYAN;
      drawStepCurve(ctx, metrics.shortPeriod, tMax, toX, toY, curColor, 2.5, true);

      ctx.fillStyle = '#7fa3c4';
      ctx.fillText('0s', padL - 2, h - 8);
      ctx.fillText('3s', padL + plotW * 0.5 - 6, h - 8);
      ctx.fillText('6s', w - padR - 14, h - 8);
      ctx.fillText('1.0', 8, toY(1.0) + 3);
      ctx.fillText('0.0', 8, toY(0) + 3);
      ctx.fillStyle = 'rgba(255,77,121,0.7)';
      ctx.fillText('--- STOCK', padL + 6, padT + 10);
      ctx.fillStyle = curColor;
      ctx.fillText('━━ CURRENT', padL + 74, padT + 10);
    } else if (mode === 'polar') {
      // Lift-Drag Polar: CL vs CD + L/D ratio curve
      const cdMax = 0.22;
      const clMaxPlot = 2.4;
      const toX = (cd: number) => padL + clamp(cd / cdMax, 0, 1) * plotW;
      const toY = (cl: number) => h - padB - clamp(cl / clMaxPlot, 0, 1) * plotH;

      const kInd = 1 / (Math.PI * metrics.oswaldE * metrics.aspectRatio);
      const kStock = 1 / (Math.PI * stockMetrics.oswaldE * stockMetrics.aspectRatio);

      // Stock polar (faint coral)
      ctx.strokeStyle = 'rgba(255, 77, 121, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i <= 50; i++) {
        const cl = (i / 50) * stockMetrics.clMax;
        const cd = stockMetrics.cd0 + kStock * cl * cl;
        const px = toX(cd);
        const py = toY(cl);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Current polar (bright cyan)
      ctx.strokeStyle = CYAN;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const cl = (i / 60) * metrics.clMax;
        const cd = metrics.cd0 + kInd * cl * cl;
        const px = toX(cd);
        const py = toY(cl);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Tangent dot at L/D max
      const clBest = Math.sqrt(metrics.cd0 / Math.max(1e-5, kInd));
      const cdBest = 2 * metrics.cd0;
      ctx.fillStyle = LIME;
      ctx.beginPath();
      ctx.arc(toX(cdBest), toY(clBest), 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = LIME;
      ctx.fillText(`L/D MAX: ${metrics.ldMax.toFixed(1)}`, padL + 8, padT + 11);
      ctx.fillStyle = '#7fa3c4';
      ctx.fillText('CD →', w - padR - 30, h - 8);
      ctx.fillText('CL', 10, padT + 8);
    } else if (mode === 'cm') {
      // Pitch Stability Curve: Cm vs Angle of Attack alpha (-6° to +16°)
      const aMin = -6;
      const aMax = 16;
      const cmRange = 0.45;
      const toX = (deg: number) => padL + ((deg - aMin) / (aMax - aMin)) * plotW;
      const toY = (cm: number) => padT + (0.5 - clamp(cm / (cmRange * 2), -0.5, 0.5)) * plotH;

      // Zero line Cm = 0
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.moveTo(padL, toY(0));
      ctx.lineTo(w - padR, toY(0));
      ctx.stroke();

      const cm0 = 0.085 - 0.015 * params.airfoilCamber + metrics.staticMargin * 0.35;
      const slopeCur = -metrics.clAlpha * metrics.staticMargin;
      const slopeStock = -stockMetrics.clAlpha * stockMetrics.staticMargin;

      // Stock Cm(alpha)
      ctx.strokeStyle = 'rgba(255, 77, 121, 0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const deg = aMin + (i / 40) * (aMax - aMin);
        const rad = (deg * Math.PI) / 180;
        const cm = 0.06 + slopeStock * rad;
        if (i === 0) ctx.moveTo(toX(deg), toY(cm));
        else ctx.lineTo(toX(deg), toY(cm));
      }
      ctx.stroke();

      // Current Cm(alpha)
      const col = metrics.staticMargin > 0.04 ? LIME : CORAL;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const deg = aMin + (i / 40) * (aMax - aMin);
        const rad = (deg * Math.PI) / 180;
        const cm = cm0 + slopeCur * rad;
        if (i === 0) ctx.moveTo(toX(deg), toY(cm));
        else ctx.lineTo(toX(deg), toY(cm));
      }
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.fillText(`dCm/dα = ${slopeCur.toFixed(2)} /rad`, padL + 8, padT + 11);
      ctx.fillStyle = '#7fa3c4';
      ctx.fillText('α (deg) →', w - padR - 54, h - 8);
      ctx.fillText('Cm', 10, padT + 8);
    } else {
      // Complex S-Plane Pole-Zero Map
      const reMin = -5.5;
      const reMax = 1.5;
      const imMax = 4.5;
      const toX = (re: number) => padL + clamp((re - reMin) / (reMax - reMin), 0, 1) * plotW;
      const toY = (im: number) => padT + (0.5 - clamp(im / (imMax * 2), -0.5, 0.5)) * plotH;

      // Unstable Right-Half Plane shading
      const zeroX = toX(0);
      ctx.fillStyle = 'rgba(255, 77, 121, 0.14)';
      ctx.fillRect(zeroX, padT, w - padR - zeroX, plotH);

      // Axes
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.moveTo(zeroX, padT);
      ctx.lineTo(zeroX, h - padB);
      ctx.moveTo(padL, toY(0));
      ctx.lineTo(w - padR, toY(0));
      ctx.stroke();

      // Optimal zeta cone (~0.55..0.85)
      ctx.strokeStyle = 'rgba(157, 255, 71, 0.28)';
      ctx.setLineDash([4, 4]);
      for (const zLine of [0.5, 0.78]) {
        const ang = Math.acos(zLine);
        ctx.beginPath();
        ctx.moveTo(zeroX, toY(0));
        ctx.lineTo(toX(-5 * Math.cos(ang)), toY(5 * Math.sin(ang)));
        ctx.moveTo(zeroX, toY(0));
        ctx.lineTo(toX(-5 * Math.cos(ang)), toY(-5 * Math.sin(ang)));
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Draw stock poles (dim coral)
      for (const p of stockMetrics.shortPeriod.poles) {
        drawCross(ctx, toX(p.re), toY(p.im), 4.5, 'rgba(255,77,121,0.55)');
      }
      // Draw current short-period poles (bright cyan/lime/coral)
      const pCol = metrics.shortPeriod.stable ? LIME : CORAL;
      for (const p of metrics.shortPeriod.poles) {
        drawCross(ctx, toX(p.re), toY(p.im), 6.5, pCol);
      }

      ctx.fillStyle = pCol;
      const p0 = metrics.shortPeriod.poles[0];
      ctx.fillText(
        `s = ${p0.re.toFixed(2)} ± j${Math.abs(p0.im).toFixed(2)}`,
        padL + 6,
        padT + 11
      );
      ctx.fillStyle = '#7fa3c4';
      ctx.fillText('Re(s)', w - padR - 30, h - 8);
      ctx.fillText('jω', 10, padT + 10);
    }

    ctx.restore();
  }, [mode, metrics, stockMetrics, params]);

  const badgeClass =
    metrics.shortPeriod.status === 'OPTIMAL'
      ? 'pill-lime'
      : metrics.shortPeriod.status === 'UNSTABLE'
        ? 'pill-coral'
        : 'pill-amber';

  return (
    <div className="telemetry-chart-card">
      <div className="chart-card-head">
        <div>
          <div className="chart-title">TRANSFER FUNCTION G(s)</div>
          <div className="chart-sub">
            ζ={metrics.shortPeriod.zeta.toFixed(2)} • ωn={metrics.shortPeriod.wn.toFixed(2)} rad/s • Mp=
            {Math.round(metrics.shortPeriod.overshootPct)}%
          </div>
        </div>
        <span className={`chart-status-pill ${badgeClass}`}>{metrics.shortPeriod.status}</span>
      </div>

      <div className="chart-mode-tabs">
        {(
          [
            ['step', 'Step G(s)'],
            ['polar', 'L/D Polar'],
            ['cm', 'Cm vs α'],
            ['splane', 'S-Plane'],
          ] as [Chart2DMode, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            className={mode === id ? 'active' : ''}
            onClick={() => setMode(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <canvas ref={canvasRef} className="chart-canvas-2d" />
    </div>
  );
};

function drawStepCurve(
  ctx: CanvasRenderingContext2D,
  tf: SecondOrderTF,
  tMax: number,
  toX: (t: number) => number,
  toY: (y: number) => number,
  color: string,
  width: number,
  normalizeByGain: boolean,
  dashed = false
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (dashed) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  const steps = 90;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * tMax;
    const raw = evaluateStepResponse(tf, t);
    const val = normalizeByGain ? raw / Math.max(0.2, tf.gain) : raw;
    const px = toX(t);
    const py = toY(val);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

function drawCross(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(x - r, y - r);
  ctx.lineTo(x + r, y + r);
  ctx.moveTo(x + r, y - r);
  ctx.lineTo(x - r, y + r);
  ctx.stroke();
  ctx.restore();
}

/* ============================================================================
   INTERACTIVE 3D ISOMETRIC STABILITY SURFACE MESH (Option B Signature!)
   ============================================================================ */

interface Surface3DProps {
  classId: AircraftClassId;
  params: DesignParams;
  metrics: AeroMetrics;
  overrides?: Partial<AdminOverrides>;
}

const AXIS_PAIRS: { label: string; x: ParamKey; y: ParamKey }[] = [
  { label: 'CG × Tail Area', x: 'cgPos', y: 'tailArea' },
  { label: 'Span × Wing Area', x: 'wingspan', y: 'wingArea' },
  { label: 'Tail Arm × CG', x: 'tailArm', y: 'cgPos' },
  { label: 'Sweep × Power', x: 'wingSweep', y: 'enginePower' },
];

export const StabilitySurface3D: React.FC<Surface3DProps> = ({
  classId,
  params,
  metrics,
  overrides,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pairIdx, setPairIdx] = useState(0);
  const [metricKey, setMetricKey] = useState<'handling' | 'overall' | 'efficiency'>('handling');
  const [yawDeg, setYawDeg] = useState(38);
  const [pitchDeg, setPitchDeg] = useState(28);
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });

  const pair = AXIS_PAIRS[pairIdx];

  const surface = useMemo(
    () => sampleOptimizationSurface(classId, params, pair.x, pair.y, metricKey, 13, overrides),
    [classId, params, pair.x, pair.y, metricKey, overrides]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 195;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#071220';
    ctx.fillRect(0, 0, w, h);

    const yaw = (yawDeg * Math.PI) / 180;
    const pitch = (pitchDeg * Math.PI) / 180;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const cx = w * 0.5;
    const cy = h * 0.62;
    const scaleXY = Math.min(w, h) * 0.56;
    const scaleZ = Math.min(w, h) * 0.42;

    const project = (nx: number, ny: number, nz: number) => {
      const gx = nx - 0.5;
      const gy = ny - 0.5;
      const rx = gx * cosY - gy * sinY;
      const ry = gx * sinY + gy * cosY;
      const sx = cx + rx * scaleXY;
      const sy = cy + ry * scaleXY * sinP - nz * scaleZ * cosP;
      return { sx, sy, depth: ry };
    };

    // Draw base 3D bounding grid
    ctx.strokeStyle = 'rgba(38, 232, 255, 0.22)';
    ctx.lineWidth = 1;
    const corners = [
      project(0, 0, 0),
      project(1, 0, 0),
      project(1, 1, 0),
      project(0, 1, 0),
    ];
    ctx.beginPath();
    ctx.moveTo(corners[0].sx, corners[0].sy);
    for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
    ctx.closePath();
    ctx.stroke();

    // Vertical Z axis
    const zTop = project(0, 0, 1);
    ctx.beginPath();
    ctx.moveTo(corners[0].sx, corners[0].sy);
    ctx.lineTo(zTop.sx, zTop.sy);
    ctx.stroke();

    // Build quads & painter-sort back-to-front
    const N = surface.zGrid.length;
    const quads: {
      pts: { sx: number; sy: number }[];
      depth: number;
      zAvg: number;
    }[] = [];

    for (let iy = 0; iy < N - 1; iy++) {
      for (let ix = 0; ix < N - 1; ix++) {
        const x0 = ix / (N - 1);
        const x1 = (ix + 1) / (N - 1);
        const y0 = iy / (N - 1);
        const y1 = (iy + 1) / (N - 1);
        const z00 = surface.zGrid[iy][ix];
        const z10 = surface.zGrid[iy][ix + 1];
        const z11 = surface.zGrid[iy + 1][ix + 1];
        const z01 = surface.zGrid[iy + 1][ix];

        const p00 = project(x0, y0, z00);
        const p10 = project(x1, y0, z10);
        const p11 = project(x1, y1, z11);
        const p01 = project(x0, y1, z01);

        quads.push({
          pts: [p00, p10, p11, p01],
          depth: (p00.depth + p10.depth + p11.depth + p01.depth) / 4,
          zAvg: (z00 + z10 + z11 + z01) / 4,
        });
      }
    }

    quads.sort((a, b) => a.depth - b.depth);

    for (const q of quads) {
      const col = surfaceHeatColor(q.zAvg);
      ctx.fillStyle = col.fill;
      ctx.strokeStyle = col.wire;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(q.pts[0].sx, q.pts[0].sy);
      ctx.lineTo(q.pts[1].sx, q.pts[1].sy);
      ctx.lineTo(q.pts[2].sx, q.pts[2].sy);
      ctx.lineTo(q.pts[3].sx, q.pts[3].sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Current Aircraft Operating Point glowing sphere + drop stem
    const curBase = project(surface.currentXNorm, surface.currentYNorm, 0);
    const curPt = project(surface.currentXNorm, surface.currentYNorm, surface.currentZ);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(curBase.sx, curBase.sy);
    ctx.lineTo(curPt.sx, curPt.sy);
    ctx.stroke();
    ctx.setLineDash([]);

    const glow = ctx.createRadialGradient(curPt.sx, curPt.sy, 1, curPt.sx, curPt.sy, 13);
    glow.addColorStop(0, '#ffffff');
    glow.addColorStop(0.35, LIME);
    glow.addColorStop(1, 'rgba(157, 255, 71, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(curPt.sx, curPt.sy, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#060d17';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(curPt.sx, curPt.sy, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Axis labels (offset cleanly outside base grid)
    ctx.font = '700 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = CYAN;
    const xLab = project(0.55, -0.25, 0);
    const yLab = project(-0.26, 0.55, 0);
    ctx.textAlign = 'center';
    ctx.fillText(PARAM_META[pair.x].shortLabel, xLab.sx, xLab.sy);
    ctx.fillText(PARAM_META[pair.y].shortLabel, yLab.sx, yLab.sy);
    ctx.fillStyle = LIME;
    ctx.fillText(metricKey.toUpperCase(), zTop.sx + 26, zTop.sy + 4);

    ctx.restore();
  }, [surface, yawDeg, pitchDeg, pair, metricKey]);

  return (
    <div className="telemetry-chart-card">
      <div className="chart-card-head">
        <div>
          <div className="chart-title">3D STABILITY SURFACE MESH</div>
          <div className="chart-sub">Drag mesh to rotate • Peak = Sweet Spot</div>
        </div>
        <select
          aria-label="3D Surface Axes"
          className="mini-select"
          value={pairIdx}
          onChange={(e) => setPairIdx(Number(e.target.value))}
        >
          {AXIS_PAIRS.map((p, i) => (
            <option key={p.label} value={i}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      <div className="chart-mode-tabs">
        {(['handling', 'overall', 'efficiency'] as const).map((m) => (
          <button key={m} className={metricKey === m ? 'active' : ''} onClick={() => setMetricKey(m)}>
            {m.toUpperCase()}
          </button>
        ))}
      </div>

      <canvas
        ref={canvasRef}
        className="chart-canvas-3d"
        onPointerDown={(e) => {
          dragRef.current = { active: true, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          dragRef.current.x = e.clientX;
          dragRef.current.y = e.clientY;
          setYawDeg((prev) => (prev + dx * 0.7) % 360);
          setPitchDeg((prev) => clamp(prev + dy * 0.45, 14, 62));
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
        }}
      />

      <div className="surface-footer-bar">
        <span>
          STABILITY: <strong className="text-lime">{metrics.stabilityLabel}</strong>
        </span>
        <span>
          CG MARGIN: <strong className="text-cyan">{(metrics.staticMargin * 100).toFixed(1)}%</strong>
        </span>
      </div>
    </div>
  );
};

function surfaceHeatColor(z: number): { fill: string; wire: string } {
  const t = clamp(z, 0, 1);
  if (t < 0.35) {
    // Low/unstable: deep coral-navy
    return {
      fill: `rgba(180, 42, 85, ${0.28 + t * 0.5})`,
      wire: 'rgba(255, 77, 121, 0.58)',
    };
  }
  if (t < 0.68) {
    // Moderate: cyber cyan
    return {
      fill: `rgba(24, 150, 195, ${0.28 + (t - 0.35) * 0.7})`,
      wire: 'rgba(38, 232, 255, 0.68)',
    };
  }
  // Sweet spot peak: electric lime-amber!
  return {
    fill: `rgba(140, 235, 72, ${0.38 + (t - 0.68) * 0.9})`,
    wire: 'rgba(185, 255, 95, 0.85)',
  };
}

/* ============================================================================
   ADMIN BODE FREQUENCY RESPONSE PLOT (Magnitude dB + Phase deg)
   ============================================================================ */

export const BodePlotCanvas: React.FC<{ tf: SecondOrderTF }> = ({ tf }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 360;
    const h = canvas.clientHeight || 150;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#071220';
    ctx.fillRect(0, 0, w, h);

    const padL = 38;
    const padR = 14;
    const padT = 14;
    const padB = 22;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.strokeStyle = 'rgba(38, 232, 255, 0.14)';
    for (let i = 0; i <= 4; i++) {
      const y = padT + (i / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
    }

    // Log frequency from 0.1 to 20 rad/s
    const logMin = Math.log10(0.1);
    const logMax = Math.log10(20);
    const toX = (wRad: number) => padL + ((Math.log10(wRad) - logMin) / (logMax - logMin)) * plotW;

    // Magnitude curve (-30 dB to +20 dB) in cyan
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i <= 70; i++) {
      const wRad = Math.pow(10, logMin + (i / 70) * (logMax - logMin));
      const { magDb } = evaluateBodePoint(tf, wRad);
      const y = padT + (1 - clamp((magDb + 30) / 50, 0, 1)) * plotH;
      if (i === 0) ctx.moveTo(toX(wRad), y);
      else ctx.lineTo(toX(wRad), y);
    }
    ctx.stroke();

    // Phase curve (0° to -180°) in amber dashed
    ctx.strokeStyle = AMBER;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= 70; i++) {
      const wRad = Math.pow(10, logMin + (i / 70) * (logMax - logMin));
      const { phaseDeg } = evaluateBodePoint(tf, wRad);
      const y = padT + clamp(-phaseDeg / 180, 0, 1) * plotH;
      if (i === 0) ctx.moveTo(toX(wRad), y);
      else ctx.lineTo(toX(wRad), y);
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // Natural frequency vertical marker
    if (tf.wn >= 0.1 && tf.wn <= 20) {
      const wnX = toX(tf.wn);
      ctx.strokeStyle = 'rgba(157, 255, 71, 0.55)';
      ctx.beginPath();
      ctx.moveTo(wnX, padT);
      ctx.lineTo(wnX, h - padB);
      ctx.stroke();
    }

    ctx.font = '600 10px "JetBrains Mono", monospace';
    ctx.fillStyle = CYAN;
    ctx.fillText('━━ MAG (dB)', padL + 6, h - padB - 18);
    ctx.fillStyle = AMBER;
    ctx.fillText('--- PHASE (°)', padL + 6, h - padB - 6);
    ctx.fillStyle = '#7fa3c4';
    ctx.fillText('0.1', padL - 2, h - 6);
    ctx.fillText('1 rad/s', toX(1) - 18, h - 6);
    ctx.fillText('10', toX(10) - 6, h - 6);
    ctx.restore();
  }, [tf]);

  return <canvas ref={canvasRef} className="chart-canvas-2d" />;
};
