import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpCircle,
  CheckCircle2,
  Lock,
  Plane,
  Play,
  RotateCcw,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { AircraftClassId, GameSaveState, ParamKey } from '../types/game';
import {
  AIRCRAFT_CLASSES,
  AIRCRAFT_CLASS_ORDER,
  getTunableRange,
  PARAM_META,
  PARAM_ORDER,
} from '../sim/aircraftCatalog';
import { computeAeroMetrics, evaluateStepResponse } from '../sim/flightDynamics';
import { drawHangarBlueprintAircraft } from '../render/aircraftDraw';
import { Aero2DChart, StabilitySurface3D } from './AeroCharts';
import { soundEngine } from '../audio/soundEngine';

const PARAM_FUN_TAG: Record<ParamKey, string> = {
  cgPos: 'Balance & Smooth Flare',
  tailArea: 'Stops Pitch Bounce',
  tailArm: 'Extra Pitch Stability',
  wingspan: 'Longer Glide & +Coins',
  wingArea: 'Slower Easy Landings',
  wingSweep: 'Cyber-Delta Top Speed',
  airfoilCamber: 'Super Lift & Short Deck',
  enginePower: 'Rocket Takeoff & Climb',
};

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
  onLaunchFlight,
}) => {
  const blueprintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pulseStartRef = useRef<number | null>(null);

  const [viewMode, setViewMode] = useState<'blueprint34' | 'top' | 'side'>('blueprint34');
  const [highlightParam, setHighlightParam] = useState<ParamKey | null>(null);
  const [pulsing, setPulsing] = useState(false);

  const classId = save.activeClassId;
  const spec = AIRCRAFT_CLASSES[classId];
  const params = save.designsByClass[classId];
  const metrics = useMemo(
    () => computeAeroMetrics(classId, params, save.adminOverrides),
    [classId, params, save.adminOverrides]
  );

  const triggerPitchPulse = () => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    pulseStartRef.current = performance.now();
    setPulsing(true);
    setViewMode('side'); // Side profile shows the 2nd-order bounce crystal-clear!
  };

  // Animated 60fps Hangar Blueprint Canvas with live 2nd-order Pitch Bounce Test!
  useEffect(() => {
    let rafId = 0;
    const render = (now: number) => {
      let pitchPulseRad = 0;
      if (pulseStartRef.current !== null) {
        const elapsed = (now - pulseStartRef.current) / 1000;
        if (elapsed > 4.2) {
          pulseStartRef.current = null;
          setPulsing(false);
        } else {
          // Animate actual 2nd-order step response!
          const resp = evaluateStepResponse(metrics.shortPeriod, elapsed);
          const norm = resp / Math.max(0.25, metrics.shortPeriod.gain);
          const fadeOut = elapsed > 3.2 ? Math.max(0, 1 - (elapsed - 3.2)) : 1;
          pitchPulseRad = Math.max(-0.42, Math.min(0.42, norm * 0.24 * fadeOut));
        }
      }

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
            pitchPulseRad,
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
    if (key === 'cgPos') return `${(val * 100).toFixed(1)}%`;
    if (key === 'wingSweep') return `${Math.round(val)}° ${metrics.wingShapeLabel}`;
    if (key === 'enginePower') return `${Math.round(val)} kW`;
    return `${val.toFixed(1)} ${PARAM_META[key].unit}`;
  };

  // Split unlocked vs locked parameters for clean, uncluttered visual hierarchy!
  const unlockedKeys = PARAM_ORDER.filter(
    (k) => save.paramUnlocks[k].unlocked || save.adminOverrides.unlockAllParams
  );
  const lockedKeys = PARAM_ORDER.filter(
    (k) => !save.paramUnlocks[k].unlocked && !save.adminOverrides.unlockAllParams
  );

  const feelSummary = useMemo(() => {
    if (!metrics.shortPeriod.stable || metrics.staticMargin <= 0.03) {
      return {
        badge: 'WILD & UNSTABLE',
        text: 'Nose is super twitchy! Slide CG forward (left) and bump Tail Area up to stabilize.',
        tone: 'tip-coral',
      };
    }
    if (metrics.shortPeriod.zeta < 0.44) {
      return {
        badge: 'BOUNCY TRIM',
        text: `Bouncy nose (ζ=${metrics.shortPeriod.zeta.toFixed(2)}) — move CG left & grow Tail Area, then hit PULSE TEST to feel it smooth out!`,
        tone: 'tip-amber',
      };
    }
    if (metrics.shortPeriod.zeta > 1.12 || metrics.shortPeriod.gain < 0.34) {
      return {
        badge: 'HEAVY NOSE',
        text: 'Plane feels sluggish — slide CG slightly right or trim excess Tail Area for sharper ring turns.',
        tone: 'tip-amber',
      };
    }
    return {
      badge: 'BUTTER SMOOTH!',
      text: `Crisp handling (ζ=${metrics.shortPeriod.zeta.toFixed(2)}, Score ${metrics.overallScore}/100)! Hit TEST FLIGHT to chain rings & nail the ×2.5 deck!`,
      tone: 'tip-lime',
    };
  }, [metrics]);

  return (
    <div className="design-lab-grid">
      {/* LEFT PANEL: STREAMLINED ACTIVE TUNING + CLEAN LOCKED UPGRADES */}
      <aside className="lab-panel-left">
        <div className="panel-section-head">
          <span>ACTIVE TUNING ({unlockedKeys.length})</span>
          <button
            id="btn-reset-stock"
            className="btn-micro-ghost"
            onClick={() => {
              soundEngine.playUiClick();
              onResetDesign();
            }}
            title="Reset active aircraft to factory defaults"
          >
            <RotateCcw size={12} />
            <span>STOCK</span>
          </button>
        </div>

        <div className="param-list-scroll">
          {unlockedKeys.map((key) => {
            const meta = PARAM_META[key];
            const unlockState = save.paramUnlocks[key];
            const range = getTunableRange(
              classId,
              key,
              unlockState.tier,
              save.adminOverrides.unlockAllParams
            );
            const value = params[key];
            const nextTierCost =
              unlockState.tier < 3 ? meta.rangeUpgradeCosts[unlockState.tier - 1] : null;
            const canUpgradeTier = nextTierCost !== null && save.coins >= nextTierCost;

            return (
              <div
                key={key}
                className={`param-card unlocked ${highlightParam === key ? 'highlighted' : ''}`}
                onMouseEnter={() => setHighlightParam(key)}
                onMouseLeave={() => setHighlightParam(null)}
              >
                <div className="param-card-top">
                  <div>
                    <span className="param-name">{meta.shortLabel}</span>
                    <span className="param-fun-sub">{PARAM_FUN_TAG[key]}</span>
                  </div>
                  <span className="param-val text-lime">{formatParamVal(key, value)}</span>
                </div>

                <div className="param-slider-row">
                  <button
                    className="step-btn"
                    onClick={() => {
                      soundEngine.playUiClick();
                      onUpdateParam(key, Math.max(range.min, Number((value - range.step).toFixed(4))));
                    }}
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
                  </div>
                  <button
                    className="step-btn"
                    onClick={() => {
                      soundEngine.playUiClick();
                      onUpdateParam(key, Math.min(range.max, Number((value + range.step).toFixed(4))));
                    }}
                    aria-label={`Increase ${meta.label}`}
                  >
                    +
                  </button>
                </div>

                {!save.adminOverrides.unlockAllParams && nextTierCost !== null && (
                  <div className="param-upgrade-bar">
                    <span className="tier-tag">LIMIT TIER {unlockState.tier}/3</span>
                    <button
                      id={`btn-upgrade-${key}`}
                      className={`btn-expand-range ${canUpgradeTier ? 'affordable' : ''}`}
                      disabled={!canUpgradeTier}
                      onClick={() => {
                        soundEngine.playUpgrade();
                        onUpgradeParamRange(key);
                      }}
                    >
                      <ArrowUpCircle size={11} />
                      <span>EXPAND ${nextTierCost.toLocaleString()}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {lockedKeys.length > 0 && (
            <>
              <div className="locked-group-divider">
                <Lock size={11} />
                <span>UNLOCK MORE PARTS ({lockedKeys.length})</span>
              </div>
              {lockedKeys.map((key) => {
                const meta = PARAM_META[key];
                const canUnlock = save.coins >= meta.unlockCost;
                return (
                  <div
                    key={key}
                    className={`param-card locked compact-lock ${canUnlock ? 'can-buy' : ''}`}
                  >
                    <div className="param-locked-row">
                      <div>
                        <span className="param-name">{meta.shortLabel}</span>
                        <span className="param-fun-sub">{PARAM_FUN_TAG[key]}</span>
                      </div>
                      <button
                        id={`btn-unlock-${key}`}
                        className={`btn-unlock-param ${canUnlock ? 'affordable' : ''}`}
                        disabled={!canUnlock}
                        onClick={() => {
                          soundEngine.playUpgrade();
                          onUnlockParam(key);
                        }}
                      >
                        <Unlock size={12} />
                        <span>${meta.unlockCost.toLocaleString()}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </aside>

      {/* CENTER PANEL: INTERACTIVE BLUEPRINT AIRCRAFT + LIVE PITCH PULSE + CLASS DEALERSHIP */}
      <section className="lab-panel-center">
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
                onClick={() => {
                  soundEngine.playUpgrade();
                  onSelectOrBuyClass(cid);
                }}
                disabled={!owned && !canAfford}
              >
                <div className="chip-head">
                  <Plane size={13} />
                  <strong>{c.code}</strong>
                  {owned && <CheckCircle2 size={12} className="text-lime" />}
                </div>
                <span className="chip-sub">
                  {owned ? `${c.passengers} Pax` : `BUY $${c.purchaseCost.toLocaleString()}`}
                </span>
              </button>
            );
          })}
        </div>

        {/* Friendly Plain-English Engineering Feedback + Instant Pulse Test */}
        <div className={`engineering-tip-banner ${feelSummary.tone}`}>
          <Sparkles size={15} className="shrink-0" />
          <div className="tip-text-wrap">
            <strong>{feelSummary.badge}:</strong> {feelSummary.text}
          </div>
          <button
            id="btn-pulse-test"
            className={`btn-pulse-test ${pulsing ? 'pulsing' : ''}`}
            onClick={triggerPitchPulse}
            title="Watch how your aircraft bounces with its current 2nd-order damping!"
          >
            <Play size={12} />
            <span>{pulsing ? 'BOUNCING...' : 'PULSE TEST'}</span>
          </button>
        </div>

        {/* Live Morphing Blueprint Viewport */}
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
                  ['top', 'TOP'],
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

          <div className="blueprint-bottom-stats">
            <div>
              <span>HANDLING</span>
              <strong className="text-lime">{metrics.handlingScore}/100</strong>
            </div>
            <div>
              <span>EFFICIENCY</span>
              <strong className="text-cyan">{metrics.efficiencyScore}/100</strong>
            </div>
            <div>
              <span>CRUISE</span>
              <strong>{Math.round(metrics.cruiseSpeedKt)} KT</strong>
            </div>
            <div>
              <span>STALL</span>
              <strong>{Math.round(metrics.stallSpeedKt)} KT</strong>
            </div>
            <div>
              <span>L/D MAX</span>
              <strong className="text-cyan">{metrics.ldMax.toFixed(1)}</strong>
            </div>
            <div>
              <span>OPT SCORE</span>
              <strong className="text-lime">{metrics.overallScore}</strong>
            </div>
          </div>
        </div>

        {/* Direct Big Launch CTA right under Blueprint for fast "Tune -> Fly!" loop */}
        <button
          id="btn-design-fly-now"
          className="btn-design-launch-cta"
          onClick={() => {
            soundEngine.playUiClick();
            onLaunchFlight();
          }}
        >
          <span>TEST THIS BUILD IN THE SKY</span>
          <ArrowRight size={17} />
        </button>
      </section>

      {/* RIGHT PANEL: LIVE 2D TRANSFER FUNCTION + 3D ISOMETRIC STABILITY SURFACE */}
      <aside className="lab-panel-right">
        <div className="panel-section-head">
          <span>FLIGHT RESPONSE CURVES</span>
          <span className="text-cyan">2ND-ORDER</span>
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
