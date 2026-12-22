import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  Info,
  Lock,
  Plane,
  RotateCcw,
  Sparkles,
  Unlock,
} from 'lucide-react';
import {
  AircraftClassId,
  GameSaveState,
  ParamKey,
} from '../types/game';
import {
  AIRCRAFT_CLASSES,
  AIRCRAFT_CLASS_ORDER,
  getTunableRange,
  PARAM_META,
  PARAM_ORDER,
} from '../sim/aircraftCatalog';
import { computeAeroMetrics } from '../sim/flightDynamics';
import { drawHangarBlueprintAircraft } from '../render/aircraftDraw';
import { Aero2DChart, StabilitySurface3D } from './AeroCharts';

interface DesignScreenProps {
  save: GameSaveState;
  onUpdateParam: (key: ParamKey, value: number) => void;
  onUnlockParam: (key: ParamKey) => void;
  onUpgradeParamRange: (key: ParamKey) => void;
  onResetDesign: () => void;
  onSelectOrBuyClass: (classId: AircraftClassId) => void;
  onLaunchFlight: () => void;
}

export const DesignScreen: React.FC<DesignScreenProps> = ({
  save,
  onUpdateParam,
  onUnlockParam,
  onUpgradeParamRange,
  onResetDesign,
  onSelectOrBuyClass,
}) => {
  const blueprintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewMode, setViewMode] = useState<'blueprint34' | 'top' | 'side'>('blueprint34');
  const [highlightParam, setHighlightParam] = useState<ParamKey | null>(null);

  const classId = save.activeClassId;
  const spec = AIRCRAFT_CLASSES[classId];
  const params = save.designsByClass[classId];
  const metrics = useMemo(
    () => computeAeroMetrics(classId, params, save.adminOverrides),
    [classId, params, save.adminOverrides]
  );

  // Animated 60fps Hangar Blueprint Canvas
  useEffect(() => {
    let rafId = 0;
    const render = (now: number) => {
      const canvas = blueprintCanvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const tw = Math.max(300, Math.floor(rect.width * dpr));
        const th = Math.max(220, Math.floor(rect.height * dpr));
        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          drawHangarBlueprintAircraft({
            ctx,
            width: rect.width,
            height: rect.height,
            classId,
            params,
            metrics,
            viewMode,
            highlightParam,
            time: now / 1000,
          });
          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [classId, params, metrics, viewMode, highlightParam]);

  const formatParamVal = (key: ParamKey, val: number): string => {
    if (key === 'cgPos') return `${(val * 100).toFixed(1)}% MAC`;
    if (key === 'wingSweep') return `${Math.round(val)}° (${metrics.wingShapeLabel})`;
    if (key === 'enginePower') return `${Math.round(val)} kW`;
    return `${val.toFixed(1)} ${PARAM_META[key].unit}`;
  };

  // Guided engineering advice banner based on current 2nd-order physics!
  const engineeringTip = useMemo(() => {
    if (!metrics.shortPeriod.stable || metrics.staticMargin <= 0.03) {
      return 'CRITICAL INSTABILITY: CG is too far aft! Shift CG Position forward (< 32% MAC) or enlarge Tail Area immediately.';
    }
    if (metrics.shortPeriod.zeta < 0.44) {
      return `UNDERDAMPED PITCH (ζ=${metrics.shortPeriod.zeta.toFixed(2)}): Expect porpoising & difficult landings. Move CG forward and increase Tail Area to push ζ toward 0.65–0.80!`;
    }
    if (metrics.shortPeriod.zeta > 1.12 || metrics.shortPeriod.gain < 0.34) {
      return `OVERDAMPED / NOSE-HEAVY (ζ=${metrics.shortPeriod.zeta.toFixed(2)}): Pitch response is sluggish and trim drag is high. Ease CG slightly aft or trim excess Tail Area.`;
    }
    if (metrics.ldMax < 11.5) {
      return 'LOW AERODYNAMIC EFFICIENCY: Increase Wingspan (aspect ratio) or trim excess Wing Area / Tail Area to climb the L/D curve.';
    }
    return `WELL-TUNED AIRFRAME (ζ=${metrics.shortPeriod.zeta.toFixed(2)}, SM=${(metrics.staticMargin * 100).toFixed(1)}%): Ready for butter-smooth landings and high Coin multipliers!`;
  }, [metrics]);

  return (
    <div className="design-lab-grid">
      {/* LEFT PANEL: MODULAR DESIGN SLIDERS WITH LOCKS & RANGE TIERS */}
      <aside className="lab-panel-left">
        <div className="panel-section-head">
          <span>MODULAR DESIGN</span>
          <button
            id="btn-reset-stock"
            className="btn-micro-ghost"
            onClick={onResetDesign}
            title="Reset active aircraft to factory defaults"
          >
            <RotateCcw size={12} />
            <span>STOCK</span>
          </button>
        </div>

        <div className="param-list-scroll">
          {PARAM_ORDER.map((key) => {
            const meta = PARAM_META[key];
            const unlockState = save.paramUnlocks[key];
            const isUnlocked = unlockState.unlocked || save.adminOverrides.unlockAllParams;
            const range = getTunableRange(classId, key, unlockState.tier, save.adminOverrides.unlockAllParams);
            const value = params[key];
            const canUnlock = save.coins >= meta.unlockCost;
            const nextTierCost =
              unlockState.tier < 3 ? meta.rangeUpgradeCosts[unlockState.tier - 1] : null;
            const canUpgradeTier = nextTierCost !== null && save.coins >= nextTierCost;

            return (
              <div
                key={key}
                className={`param-card ${isUnlocked ? 'unlocked' : 'locked'} ${
                  highlightParam === key ? 'highlighted' : ''
                }`}
                onMouseEnter={() => setHighlightParam(key)}
                onMouseLeave={() => setHighlightParam(null)}
              >
                <div className="param-card-top">
                  <span className="param-name">{meta.shortLabel}</span>
                  <span className={`param-val ${isUnlocked ? 'text-lime' : 'text-coral'}`}>
                    {formatParamVal(key, value)}
                  </span>
                </div>

                {isUnlocked ? (
                  <>
                    <div className="param-slider-row">
                      <button
                        className="step-btn"
                        onClick={() =>
                          onUpdateParam(key, Math.max(range.min, Number((value - range.step).toFixed(4))))
                        }
                        aria-label={`Decrease ${meta.label}`}
                      >
                        −
                      </button>
                      <div className="slider-wrap">
                        <input
                          id={`slider-${key}`}
                          type="range"
                          className="cyber-slider"
                          min={range.min}
                          max={range.max}
                          step={range.step}
                          value={value}
                          onChange={(e) => onUpdateParam(key, Number(e.target.value))}
                        />
                        <div className="slider-bounds-meta">
                          <span>
                            {key === 'cgPos' ? `${(range.min * 100).toFixed(0)}%` : range.min.toFixed(1)}
                          </span>
                          <span className="tier-tag">
                            {save.adminOverrides.unlockAllParams ? 'ADMIN FULL' : `RANGE T${unlockState.tier}/3`}
                          </span>
                          <span>
                            {key === 'cgPos' ? `${(range.max * 100).toFixed(0)}%` : range.max.toFixed(1)}
                          </span>
                        </div>
                      </div>
                      <button
                        className="step-btn"
                        onClick={() =>
                          onUpdateParam(key, Math.min(range.max, Number((value + range.step).toFixed(4))))
                        }
                        aria-label={`Increase ${meta.label}`}
                      >
                        +
                      </button>
                    </div>

                    {!save.adminOverrides.unlockAllParams && nextTierCost !== null && (
                      <div className="param-upgrade-bar">
                        <span className="param-hint-mini" title={meta.description}>
                          <Info size={11} /> Limited T{unlockState.tier} window
                        </span>
                        <button
                          id={`btn-upgrade-${key}`}
                          className={`btn-expand-range ${canUpgradeTier ? 'affordable' : ''}`}
                          disabled={!canUpgradeTier}
                          onClick={() => onUpgradeParamRange(key)}
                        >
                          <ArrowUpCircle size={11} />
                          <span>EXPAND • ${nextTierCost.toLocaleString()}</span>
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="param-locked-row">
                    <div className="locked-bar-dummy">
                      <Lock size={13} className="text-coral" />
                      <span>PARAMETER LOCKED</span>
                    </div>
                    <button
                      id={`btn-unlock-${key}`}
                      className={`btn-unlock-param ${canUnlock ? 'affordable' : ''}`}
                      disabled={!canUnlock}
                      onClick={() => onUnlockParam(key)}
                    >
                      <Unlock size={12} />
                      <span>${meta.unlockCost.toLocaleString()}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* CENTER PANEL: INTERACTIVE BLUEPRINT AIRCRAFT BAY + CLASS SELECTOR + KPI DECK */}
      <section className="lab-panel-center">
        {/* Aircraft Class Hangar Switcher / Dealership Strip */}
        <div className="aircraft-class-strip">
          {AIRCRAFT_CLASS_ORDER.map((cid) => {
            const c = AIRCRAFT_CLASSES[cid];
            const owned = save.ownedClasses.includes(cid);
            const active = cid === classId;
            const canAfford = save.coins >= c.purchaseCost;
            return (
              <button
                key={cid}
                id={`btn-class-${cid}`}
                className={`class-chip ${active ? 'active' : ''} ${owned ? 'owned' : 'buyable'}`}
                onClick={() => onSelectOrBuyClass(cid)}
                disabled={!owned && !canAfford}
              >
                <div className="chip-head">
                  <Plane size={13} />
                  <strong>{c.code}</strong>
                  {owned && <CheckCircle2 size={12} className="text-lime" />}
                </div>
                <span className="chip-sub">
                  {owned ? `${c.passengers} Pax • ${c.propulsion}` : `BUY $${c.purchaseCost.toLocaleString()}`}
                </span>
              </button>
            );
          })}
        </div>

        {/* Engineering Guidance Banner */}
        <div
          className={`engineering-tip-banner ${
            metrics.shortPeriod.status === 'OPTIMAL'
              ? 'tip-lime'
              : metrics.shortPeriod.status === 'UNSTABLE'
                ? 'tip-coral'
                : 'tip-amber'
          }`}
        >
          <Sparkles size={15} />
          <span>{engineeringTip}</span>
        </div>

        {/* Live Morphing Blueprint Aircraft Canvas */}
        <div className="blueprint-viewport-wrap">
          <div className="blueprint-top-overlay">
            <div className="blueprint-model-badge">
              <span>{spec.code}</span>
              <strong>{spec.name}</strong>
              <em>{spec.role}</em>
            </div>
            <div className="blueprint-view-toggle">
              {(
                [
                  ['blueprint34', '3/4 ISO'],
                  ['top', 'TOP PLAN'],
                  ['side', 'SIDE'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  className={viewMode === m ? 'active' : ''}
                  onClick={() => setViewMode(m)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <canvas ref={blueprintCanvasRef} className="blueprint-canvas" />

          {/* Bottom Physical Readout Ribbon */}
          <div className="blueprint-bottom-stats">
            <div>
              <span>MASS</span>
              <strong>{Math.round(metrics.totalMass).toLocaleString()} kg</strong>
            </div>
            <div>
              <span>ASPECT RATIO</span>
              <strong>{metrics.aspectRatio.toFixed(1)}</strong>
            </div>
            <div>
              <span>L/D MAX</span>
              <strong className="text-cyan">{metrics.ldMax.toFixed(1)}</strong>
            </div>
            <div>
              <span>V_STALL</span>
              <strong>{Math.round(metrics.stallSpeedKt)} KT</strong>
            </div>
            <div>
              <span>V_CRUISE</span>
              <strong className="text-lime">{Math.round(metrics.cruiseSpeedKt)} KT</strong>
            </div>
            <div>
              <span>TAIL VOL VH</span>
              <strong>{metrics.tailVolumeVh.toFixed(2)}</strong>
            </div>
          </div>
        </div>

        {/* Optimization Score Meters (Shows why maxing everything fails!) */}
        <div className="optimization-score-deck">
          <ScoreMeter label="HANDLING (ζ)" value={metrics.handlingScore} color="lime" />
          <ScoreMeter label="EFF (L/D)" value={metrics.efficiencyScore} color="cyan" />
          <ScoreMeter label="SPEED" value={metrics.speedScore} color="amber" />
          <ScoreMeter label="COMFORT" value={metrics.comfortScore} color="cyan" />
          <div className="overall-opt-badge">
            <span>OPT SCORE</span>
            <strong>{metrics.overallScore}</strong>
          </div>
        </div>
      </section>

      {/* RIGHT PANEL: LIVE 2D TRANSFER FUNCTION + 3D ISOMETRIC STABILITY SURFACE */}
      <aside className="lab-panel-right">
        <div className="panel-section-head">
          <span>AERODYNAMIC TELEMETRY</span>
          <span className="text-cyan">LIVE 2ND-ORDER</span>
        </div>
        <Aero2DChart
          classId={classId}
          params={params}
          metrics={metrics}
          overrides={save.adminOverrides}
        />
        <StabilitySurface3D
          classId={classId}
          params={params}
          metrics={metrics}
          overrides={save.adminOverrides}
        />
      </aside>
    </div>
  );
};

const ScoreMeter: React.FC<{ label: string; value: number; color: 'lime' | 'cyan' | 'amber' }> = ({
  label,
  value,
  color,
}) => (
  <div className="score-meter-box">
    <div className="score-meter-head">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
    <div className="score-meter-track">
      <div className={`score-meter-fill fill-${color}`} style={{ width: `${value}%` }} />
    </div>
  </div>
);
