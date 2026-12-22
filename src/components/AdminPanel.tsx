import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Coins,
  Cpu,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { AdminOverrides, GameSaveState, SecondOrderTF } from '../types/game';
import { AIRCRAFT_CLASSES } from '../sim/aircraftCatalog';
import { computeAeroMetrics } from '../sim/flightDynamics';
import { Aero2DChart, BodePlotCanvas } from './AeroCharts';

interface AdminPanelProps {
  save: GameSaveState;
  onUpdateOverrides: (patch: Partial<AdminOverrides>) => void;
  onGrantTestCoins: (amount: number) => void;
  onUnlockAllAircraft: () => void;
  onResetSave: () => void;
  onOpenEditor: () => void;
  onExitHidden: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  save,
  onUpdateOverrides,
  onGrantTestCoins,
  onUnlockAllAircraft,
  onResetSave,
  onOpenEditor,
  onExitHidden,
}) => {
  const [selectedTfKey, setSelectedTfKey] = useState<'shortPeriod' | 'phugoid' | 'propulsion'>(
    'shortPeriod'
  );

  const classId = save.activeClassId;
  const spec = AIRCRAFT_CLASSES[classId];
  const params = save.designsByClass[classId];
  const metrics = useMemo(
    () => computeAeroMetrics(classId, params, save.adminOverrides),
    [classId, params, save.adminOverrides]
  );

  const activeTf: SecondOrderTF = metrics[selectedTfKey];

  const tfCards: { key: 'shortPeriod' | 'phugoid' | 'propulsion'; tf: SecondOrderTF }[] = [
    { key: 'shortPeriod', tf: metrics.shortPeriod },
    { key: 'phugoid', tf: metrics.phugoid },
    { key: 'propulsion', tf: metrics.propulsion },
  ];

  const formatPole = (re: number, im: number) => {
    if (Math.abs(im) < 0.001) return `${re.toFixed(3)}`;
    return `${re.toFixed(3)} ${im >= 0 ? '+' : '−'} j${Math.abs(im).toFixed(3)}`;
  };

  return (
    <div className="admin-panel-layout">
      <div className="admin-header-strip">
        <div>
          <span className="admin-kicker">HIDDEN DEVELOPER ROUTE // #/admin</span>
          <h2>
            <Cpu size={20} className="text-cyan" /> 2ND-ORDER TRANSFER FUNCTION ADMIN PANEL —{' '}
            <span className="text-lime">{spec.name}</span>
          </h2>
        </div>

        <div className="admin-quick-tools">
          <button
            id="btn-admin-unlock-params"
            className={`btn-cyber-outline ${save.adminOverrides.unlockAllParams ? 'active-lime' : ''}`}
            onClick={() =>
              onUpdateOverrides({ unlockAllParams: !save.adminOverrides.unlockAllParams })
            }
          >
            <Unlock size={14} />
            <span>
              {save.adminOverrides.unlockAllParams ? 'ALL PARAMS UNLOCKED' : 'UNLOCK ALL PARAMS'}
            </span>
          </button>
          <button
            id="btn-admin-coins"
            className="btn-cyber-outline"
            onClick={() => onGrantTestCoins(25000)}
          >
            <Coins size={14} />
            <span>+25,000 COINS</span>
          </button>
          <button
            id="btn-admin-aircraft"
            className="btn-cyber-outline"
            onClick={onUnlockAllAircraft}
          >
            <span>UNLOCK ALL AIRCRAFT</span>
          </button>
          <button id="btn-admin-editor" className="btn-cyber-lime" onClick={onOpenEditor}>
            <Sparkles size={14} />
            <span>LEVEL EDITOR (#/editor)</span>
          </button>
          <button id="btn-admin-reset" className="btn-cyber-danger" onClick={onResetSave}>
            <RotateCcw size={14} />
            <span>RESET SAVE</span>
          </button>
          <button id="btn-admin-back" className="btn-cyber-outline" onClick={onExitHidden}>
            <ArrowLeft size={14} />
            <span>BACK TO GAME</span>
          </button>
        </div>
      </div>

      {/* THREE 2ND-ORDER TRANSFER FUNCTION EQUATION CARDS */}
      <div className="tf-equation-grid">
        {tfCards.map(({ key, tf }) => {
          const isSelected = key === selectedTfKey;
          const signA1 = tf.a1 >= 0 ? '+' : '−';
          const signA0 = tf.a0 >= 0 ? '+' : '−';
          return (
            <div
              key={key}
              className={`tf-card ${isSelected ? 'selected' : ''}`}
              onClick={() => setSelectedTfKey(key)}
            >
              <div className="tf-card-head">
                <div>
                  <strong>{tf.name}</strong>
                  <span className="tf-io-label">
                    {tf.inputLabel} → {tf.outputLabel}
                  </span>
                </div>
                <span
                  className={`chart-status-pill ${
                    tf.status === 'OPTIMAL'
                      ? 'pill-lime'
                      : tf.status === 'UNSTABLE'
                        ? 'pill-coral'
                        : 'pill-amber'
                  }`}
                >
                  {tf.status}
                </span>
              </div>

              {/* Exact Formatted Laplace Transfer Function Fraction */}
              <div className="laplace-box">
                <div className="laplace-lhs">{tf.symbol} =</div>
                <div className="laplace-frac">
                  <div className="laplace-num">{tf.num.toFixed(3)}</div>
                  <div className="laplace-bar" />
                  <div className="laplace-den">
                    s² {signA1} {Math.abs(tf.a1).toFixed(3)}s {signA0} {Math.abs(tf.a0).toFixed(3)}
                  </div>
                </div>
              </div>

              <div className="tf-metrics-mini">
                <div>
                  <span>Damping ζ</span>
                  <strong className={tf.zeta < 0.42 || !tf.stable ? 'text-coral' : 'text-lime'}>
                    {tf.zeta.toFixed(3)}
                  </strong>
                </div>
                <div>
                  <span>Nat. Freq ωn</span>
                  <strong className="text-cyan">{tf.wn.toFixed(3)} rad/s</strong>
                </div>
                <div>
                  <span>DC Gain K</span>
                  <strong>{tf.gain.toFixed(3)}</strong>
                </div>
                <div>
                  <span>Overshoot Mp</span>
                  <strong>{tf.overshootPct.toFixed(1)}%</strong>
                </div>
                <div>
                  <span>Settling Ts (2%)</span>
                  <strong>{tf.settlingTime.toFixed(2)} s</strong>
                </div>
                <div>
                  <span>Poles s₁,₂</span>
                  <strong className="pole-str">
                    {formatPole(tf.poles[0].re, tf.poles[0].im)}
                  </strong>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* LOWER GRID: LIVE PLOTS + AERODYNAMIC COEFFICIENTS + OVERRIDE SANDBOX */}
      <div className="admin-lower-grid">
        {/* Column 1: Interactive Step / S-Plane / Polar + Bode Plot */}
        <div className="admin-col-charts">
          <Aero2DChart
            classId={classId}
            params={params}
            metrics={metrics}
            overrides={save.adminOverrides}
          />
          <div className="telemetry-chart-card">
            <div className="chart-card-head">
              <div>
                <div className="chart-title">BODE FREQUENCY RESPONSE — {activeTf.name.toUpperCase()}</div>
                <div className="chart-sub">
                  Magnitude (dB) & Phase (°) • Vertical line = ωn ({activeTf.wn.toFixed(2)} rad/s)
                </div>
              </div>
              <Activity size={16} className="text-cyan" />
            </div>
            <BodePlotCanvas tf={activeTf} />
          </div>
        </div>

        {/* Column 2: Full Aerodynamic & Structural Derivatives Table */}
        <div className="admin-card">
          <div className="panel-section-head">
            <span>AERODYNAMIC & INERTIAL MODEL DERIVATIVES</span>
            <span className="text-lime">{spec.code}</span>
          </div>
          <div className="derivatives-table">
            <Row k="Total Mass (M)" v={`${metrics.totalMass.toFixed(1)} kg`} />
            <Row k="Wing / Tail / Engine Mass" v={`${Math.round(metrics.wingMass)} / ${Math.round(metrics.tailMass)} / ${Math.round(metrics.engineMass)} kg`} />
            <Row k="Pitch Moment of Inertia (Iy)" v={`${Math.round(metrics.inertiaIy).toLocaleString()} kg·m²`} />
            <Row k="Aspect Ratio (AR = b²/S)" v={metrics.aspectRatio.toFixed(2)} />
            <Row k="Mean Aerodynamic Chord (c̄)" v={`${metrics.mac.toFixed(2)} m`} />
            <Row k="Horizontal Tail Volume (VH)" v={metrics.tailVolumeVh.toFixed(3)} />
            <Row k="Neutral Point (x_np)" v={`${(metrics.neutralPoint * 100).toFixed(2)}% MAC`} />
            <Row k="CG Position (x_cg)" v={`${(params.cgPos * 100).toFixed(2)}% MAC`} />
            <Row
              k="Static Margin (SM = x_np − x_cg)"
              v={`${(metrics.staticMargin * 100).toFixed(2)}% MAC`}
              accent={metrics.staticMargin > 0.04 ? 'lime' : 'coral'}
            />
            <Row k="Lift Curve Slope (CLα)" v={`${metrics.clAlpha.toFixed(3)} /rad`} />
            <Row k="CL0 / CLmax" v={`${metrics.cl0.toFixed(2)} / ${metrics.clMax.toFixed(2)}`} />
            <Row k="Zero-Lift Drag (CD0) / Trim Drag" v={`${metrics.cd0.toFixed(4)} / ${metrics.trimDrag.toFixed(4)}`} />
            <Row k="Oswald Efficiency (e)" v={metrics.oswaldE.toFixed(3)} />
            <Row k="Max Lift-to-Drag (L/D max)" v={metrics.ldMax.toFixed(2)} accent="cyan" />
            <Row k="Stall Speed / Cruise Speed" v={`${metrics.stallSpeedKt.toFixed(1)} KT / ${metrics.cruiseSpeedKt.toFixed(1)} KT`} />
            <Row k="Max Thrust / T:W Ratio" v={`${(metrics.maxThrustN / 1000).toFixed(1)} kN / ${metrics.thrustToWeight.toFixed(2)}`} />
            <Row k="Fuel Burn Rate" v={`${metrics.fuelBurnKgPerMin.toFixed(2)} kg/min`} />
          </div>
        </div>

        {/* Column 3: Live Physics Override Sliders */}
        <div className="admin-card">
          <div className="panel-section-head">
            <span>LIVE PHYSICS SANDBOX OVERRIDES</span>
            <ShieldAlert size={14} className="text-amber" />
          </div>
          <p className="admin-note">
            Scale the 2nd-order transfer function parameters directly to inspect extreme damping,
            natural frequency, or gust behavior during live flight testing.
          </p>

          <div className="override-control">
            <div className="override-head">
              <span>Damping Multiplier (ζ scale)</span>
              <strong className="text-lime">{save.adminOverrides.dampingMultiplier.toFixed(2)}×</strong>
            </div>
            <input
              type="range"
              className="cyber-slider"
              min={0.3}
              max={2.2}
              step={0.05}
              value={save.adminOverrides.dampingMultiplier}
              onChange={(e) => onUpdateOverrides({ dampingMultiplier: Number(e.target.value) })}
            />
          </div>

          <div className="override-control">
            <div className="override-head">
              <span>Natural Frequency Multiplier (ωn scale)</span>
              <strong className="text-cyan">{save.adminOverrides.wnMultiplier.toFixed(2)}×</strong>
            </div>
            <input
              type="range"
              className="cyber-slider"
              min={0.5}
              max={2.0}
              step={0.05}
              value={save.adminOverrides.wnMultiplier}
              onChange={(e) => onUpdateOverrides({ wnMultiplier: Number(e.target.value) })}
            />
          </div>

          <div className="override-control">
            <div className="override-head">
              <span>Atmospheric Wind Gust Intensity</span>
              <strong className="text-amber">{save.adminOverrides.windGustScale.toFixed(2)}×</strong>
            </div>
            <input
              type="range"
              className="cyber-slider"
              min={0}
              max={2.5}
              step={0.1}
              value={save.adminOverrides.windGustScale}
              onChange={(e) => onUpdateOverrides({ windGustScale: Number(e.target.value) })}
            />
          </div>

          <label className="override-checkbox">
            <input
              type="checkbox"
              checked={save.adminOverrides.showPhysicsVectors}
              onChange={(e) => onUpdateOverrides({ showPhysicsVectors: e.target.checked })}
            />
            <span>Render Holographic CG & Pitch Arc Overlay in Flight</span>
          </label>

          <button
            className="btn-cyber-outline full-w"
            onClick={() =>
              onUpdateOverrides({
                dampingMultiplier: 1.0,
                wnMultiplier: 1.0,
                windGustScale: 1.0,
                showPhysicsVectors: true,
              })
            }
          >
            RESTORE NOMINAL PHYSICS (1.00×)
          </button>
        </div>
      </div>
    </div>
  );
};

const Row: React.FC<{ k: string; v: string; accent?: 'lime' | 'cyan' | 'coral' }> = ({
  k,
  v,
  accent,
}) => (
  <div className="deriv-row">
    <span>{k}</span>
    <strong className={accent ? `text-${accent}` : ''}>{v}</strong>
  </div>
);
