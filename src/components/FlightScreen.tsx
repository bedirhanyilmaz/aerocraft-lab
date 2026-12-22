import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Coins,
  Compass,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Wind,
} from 'lucide-react';
import {
  AeroMetrics,
  FlightResult,
  GameSaveState,
  GameTab,
  MissionSpec,
} from '../types/game';
import { AIRCRAFT_CLASSES, MISSIONS } from '../sim/aircraftCatalog';
import { clamp, computeAeroMetrics } from '../sim/flightDynamics';
import { createFlightSimState, FlightSimState, stepFlightSim } from '../sim/flightEngine';
import { drawFlightAircraft } from '../render/aircraftDraw';

interface FlightScreenProps {
  save: GameSaveState;
  mission: MissionSpec;
  onSelectMission: (missionId: number) => void;
  onFlightComplete: (result: FlightResult) => void;
  onNavigate: (tab: GameTab) => void;
  onLiveStateChange?: (sim: FlightSimState, metrics: AeroMetrics) => void;
}

interface HudSnapshot {
  altM: number;
  iasKt: number;
  pitchDeg: number;
  alphaDeg: number;
  vyMs: number;
  fuelPct: number;
  throttlePct: number;
  pitchCmd: number;
  phase: FlightSimState['phase'];
  progressPct: number;
  distToDestM: number;
  stallWarning: boolean;
  overspeedWarning: boolean;
  onGround: boolean;
  reachedCruise: boolean;
  result: FlightResult | null;
}

export const FlightScreen: React.FC<FlightScreenProps> = ({
  save,
  mission,
  onSelectMission,
  onFlightComplete,
  onNavigate,
  onLiveStateChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const throttleTrackRef = useRef<HTMLDivElement | null>(null);
  const pitchPadRef = useRef<HTMLDivElement | null>(null);

  const simRef = useRef<FlightSimState>(createFlightSimState(save.activeClassId, mission));
  const keysRef = useRef<Set<string>>(new Set());
  const draggingThrottleRef = useRef(false);
  const draggingPitchRef = useRef(false);
  const reportedResultRef = useRef(false);
  const gustPulseRef = useRef(0);

  const [paused, setPaused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);
  const [hud, setHud] = useState<HudSnapshot>(() => ({
    altM: 0,
    iasKt: 0,
    pitchDeg: 0,
    alphaDeg: 0,
    vyMs: 0,
    fuelPct: 100,
    throttlePct: 0,
    pitchCmd: 0,
    phase: 'TAKEOFF',
    progressPct: 0,
    distToDestM: mission.distanceM + 840,
    stallWarning: false,
    overspeedWarning: false,
    onGround: true,
    reachedCruise: false,
    result: null,
  }));

  const activeParams = save.designsByClass[save.activeClassId];
  const activeSpec = AIRCRAFT_CLASSES[save.activeClassId];
  const metrics = useMemo(
    () => computeAeroMetrics(save.activeClassId, activeParams, save.adminOverrides),
    [save.activeClassId, activeParams, save.adminOverrides]
  );

  const resetFlight = useCallback(() => {
    simRef.current = createFlightSimState(save.activeClassId, mission);
    reportedResultRef.current = false;
    setPaused(false);
    setHud({
      altM: 0,
      iasKt: 0,
      pitchDeg: 0,
      alphaDeg: 0,
      vyMs: 0,
      fuelPct: 100,
      throttlePct: 0,
      pitchCmd: 0,
      phase: 'TAKEOFF',
      progressPct: 0,
      distToDestM: simRef.current.destRunwayStartX - simRef.current.x,
      stallWarning: false,
      overspeedWarning: false,
      onGround: true,
      reachedCruise: false,
      result: null,
    });
  }, [save.activeClassId, mission]);

  // Reset sim whenever mission or active aircraft class/params change
  useEffect(() => {
    resetFlight();
  }, [resetFlight, activeParams]);

  // Keyboard bindings (W/S throttle, ArrowUp/ArrowDown pitch, Space reset/pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'Space', ' '].includes(e.key)) {
        e.preventDefault();
      }
      keysRef.current.add(e.key.toLowerCase());
      if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey) {
        resetFlight();
      }
      if (e.key.toLowerCase() === 'p') {
        setPaused((prev) => !prev);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [resetFlight]);

  // Throttle pointer handler
  const updateThrottleFromClientY = useCallback((clientY: number) => {
    const el = throttleTrackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const norm = clamp(1 - (clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    simRef.current.throttleCmd = norm;
  }, []);

  // Pitch stick pointer handler (drag UP = nose UP / climb, drag DOWN = nose DOWN / dive)
  const updatePitchFromClientY = useCallback((clientY: number) => {
    const el = pitchPadRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const centerY = rect.top + rect.height / 2;
    const norm = clamp(-(clientY - centerY) / (rect.height * 0.42), -1, 1);
    simRef.current.pitchCmd = norm;
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (draggingThrottleRef.current) {
        updateThrottleFromClientY(e.clientY);
      }
      if (draggingPitchRef.current) {
        updatePitchFromClientY(e.clientY);
      }
    };
    const onPointerUp = () => {
      draggingThrottleRef.current = false;
      if (draggingPitchRef.current) {
        draggingPitchRef.current = false;
        simRef.current.pitchCmd = 0; // spring-return stick to center
      }
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [updateThrottleFromClientY, updatePitchFromClientY]);

  // Main 60 FPS simulation & Tactical Cyber-Vector rendering loop
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudTimer = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const sim = simRef.current;

      if (!paused && sim.phase !== 'COMPLETE' && sim.phase !== 'CRASHED') {
        // Apply keyboard inputs smoothly
        const keys = keysRef.current;
        if (keys.has('w')) {
          sim.throttleCmd = clamp(sim.throttleCmd + 0.65 * dt, 0, 1);
        }
        if (keys.has('s')) {
          sim.throttleCmd = clamp(sim.throttleCmd - 0.65 * dt, 0, 1);
        }
        if (!draggingPitchRef.current) {
          let targetPitch = 0;
          if (keys.has('arrowup')) targetPitch += 0.9;
          if (keys.has('arrowdown')) targetPitch -= 0.9;
          sim.pitchCmd += (targetPitch - sim.pitchCmd) * Math.min(1, 14 * dt);
        }

        const liveMetrics = stepFlightSim(
          sim,
          dt,
          save.activeClassId,
          activeParams,
          mission,
          save,
          save.adminOverrides,
          gustPulseRef.current
        );
        gustPulseRef.current *= Math.pow(0.05, dt);

        if (sim.result && !reportedResultRef.current) {
          reportedResultRef.current = true;
          onFlightComplete(sim.result);
        }

        hudTimer += dt;
        if (hudTimer >= 0.05 || sim.result) {
          hudTimer = 0;
          const totalTrip = Math.max(1, sim.destRunwayStartX - 110);
          setHud({
            altM: Math.max(0, Math.round(sim.alt)),
            iasKt: Math.round(sim.speed * 1.94384),
            pitchDeg: Number(((sim.pitch * 180) / Math.PI).toFixed(1)),
            alphaDeg: Number(((sim.alpha * 180) / Math.PI).toFixed(1)),
            vyMs: Number(sim.vy.toFixed(1)),
            fuelPct: Math.round((sim.fuelKg / Math.max(1, sim.fuelMaxKg)) * 100),
            throttlePct: Math.round(sim.throttleCmd * 100),
            pitchCmd: sim.pitchCmd,
            phase: sim.phase,
            progressPct: clamp(((sim.x - 110) / totalTrip) * 100, 0, 100),
            distToDestM: Math.max(0, Math.round(sim.destRunwayStartX - sim.x)),
            stallWarning: sim.stallWarning,
            overspeedWarning: sim.overspeedWarning,
            onGround: sim.onGround,
            reachedCruise: sim.reachedCruiseCorridor,
            result: sim.result,
          });
          onLiveStateChange?.(sim, liveMetrics);
        }
      }

      // Draw Main Flight Scene
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(320, Math.floor(rect.width * dpr));
        const targetH = Math.max(200, Math.floor(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          renderFlightScene(ctx, rect.width, rect.height, sim, mission, save, metrics);
          ctx.restore();
        }
      }

      // Draw Top-Right Mini Live Pitch Oscilloscope
      const scope = scopeCanvasRef.current;
      if (scope) {
        const ctx = scope.getContext('2d');
        if (ctx) {
          renderMiniScope(ctx, scope.width, scope.height, sim, metrics);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [paused, save, activeParams, mission, metrics, onFlightComplete, onLiveStateChange]);

  const stabilityColorClass =
    metrics.stabilityLabel === 'OPTIMAL'
      ? 'badge-lime'
      : metrics.stabilityLabel === 'STABLE'
        ? 'badge-cyan'
        : metrics.stabilityLabel === 'OSCILLATORY' || metrics.stabilityLabel === 'SLUGGISH'
          ? 'badge-amber'
          : 'badge-coral';

  const checklistSteps = [
    {
      label: 'Accelerate on Runway (Throttle ≥ 70%)',
      done: !hud.onGround || hud.iasKt >= Math.round(metrics.stallSpeedKt * 0.85),
      active: hud.phase === 'TAKEOFF' && hud.onGround,
    },
    {
      label: `Rotate & Climb to ${mission.targetAltMin}–${mission.targetAltMax}m`,
      done: hud.reachedCruise,
      active: hud.phase === 'CLIMB',
    },
    {
      label: 'Stabilize Level Cruise to Skyport',
      done: hud.phase === 'APPROACH' || hud.phase === 'ROLLOUT' || hud.phase === 'COMPLETE',
      active: hud.phase === 'CRUISE',
    },
    {
      label: 'Descend, Cut Throttle & Flare to Land',
      done: hud.phase === 'COMPLETE',
      active: hud.phase === 'APPROACH' || hud.phase === 'ROLLOUT',
    },
  ];

  const activeStepIdx = checklistSteps.findIndex((s) => !s.done);
  const activeStepText =
    activeStepIdx >= 0
      ? `${activeStepIdx + 1}/4: ${checklistSteps[activeStepIdx].label}`
      : 'Landing Complete!';

  const nextMission = MISSIONS.find((m) => m.id === mission.id + 1);

  return (
    <div className="flight-screen">
      {/* Full-Bleed Tactical Cyber-Vector Flight Canvas */}
      <canvas ref={canvasRef} className="flight-canvas" />

      {/* TOP-LEFT: Fuel, Mission Selector & Level 1 Flight Guide (Desktop/Tablet) */}
      <div className="hud-top-left">
        <div className="hud-fuel-panel">
          <div className="hud-fuel-bar-track">
            <div className="hud-fuel-bar-fill" style={{ width: `${hud.fuelPct}%` }} />
          </div>
          <div className="hud-fuel-meta">
            <span>FUEL: <strong>{hud.fuelPct}%</strong></span>
            <span className={`sys-tag ${stabilityColorClass}`}>
              ζ={metrics.shortPeriod.zeta.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="hud-mission-box">
          <div className="hud-mission-header">
            <span className="mission-code">{mission.code}</span>
            <select
              id="mission-selector"
              aria-label="Select Flight Mission"
              className="mission-select"
              value={mission.id}
              onChange={(e) => onSelectMission(Number(e.target.value))}
            >
              {MISSIONS.map((m) => {
                const locked = m.id > 1 && !save.hangarUnlocked;
                return (
                  <option key={m.id} value={m.id} disabled={locked}>
                    {m.code}: {m.destination} {locked ? '(Complete Lvl 1)' : ''}
                  </option>
                );
              })}
            </select>
          </div>
          <div className="hud-checklist">
            {checklistSteps.map((s, idx) => (
              <div
                key={idx}
                className={`check-row ${s.done ? 'done' : s.active ? 'active' : ''}`}
              >
                <span className="check-dot">{s.done ? '✓' : idx + 1}</span>
                <span>{s.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* TOP-CENTER: Chamfered Tactical Telemetry Bar (ALT / IAS / V/S / COINS + STABILITY PILL) */}
      <div className="hud-top-center">
        <div className="hud-telemetry-bar">
          <div className="tel-item">
            <span className="tel-label">ALT</span>
            <span className="tel-val">{hud.altM}m</span>
          </div>
          <div className="tel-divider" />
          <div className="tel-item">
            <span className="tel-label">IAS</span>
            <span className="tel-val">{hud.iasKt} KT</span>
          </div>
          <div className="tel-divider" />
          <div className="tel-item">
            <span className="tel-label">V/S</span>
            <span className={`tel-val ${hud.vyMs < -mission.maxLandingSinkMs ? 'text-coral' : ''}`}>
              {hud.vyMs >= 0 ? `+${hud.vyMs}` : hud.vyMs}
            </span>
          </div>
          <div className="tel-divider tel-fuel-mobile" />
          <div className="tel-item tel-fuel-mobile">
            <span className="tel-label">FUEL</span>
            <span className="tel-val text-cyan">{hud.fuelPct}%</span>
          </div>
          <div className="tel-divider tel-coins-desktop" />
          <div className="tel-item coins-item tel-coins-desktop">
            <Coins size={15} className="icon-gold" />
            <span className="tel-val text-lime">{save.coins.toLocaleString()}</span>
          </div>
        </div>

        <div className={`stability-pill ${stabilityColorClass}`}>
          STABILITY: {metrics.stabilityLabel}
          {metrics.shortPeriod.zeta < 0.35 && (
            <span className="stability-extra"> — HIGH OSCILLATION!</span>
          )}
        </div>

        {/* Route Progress Strip */}
        <div className="route-progress-strip">
          <span className="route-origin-label">{mission.origin}</span>
          <div className="route-track">
            <div className="route-fill" style={{ width: `${hud.progressPct}%` }} />
            <div className="route-plane-dot" style={{ left: `${hud.progressPct}%` }} />
          </div>
          <span>
            {hud.distToDestM > 0 ? `${(hud.distToDestM / 1000).toFixed(1)} km` : 'RUNWAY'}
          </span>
        </div>

        {/* Compact Mobile Objective Hint (shown when desktop mission box is hidden) */}
        <div className="mobile-step-hint">{activeStepText}</div>

        {(hud.stallWarning || hud.overspeedWarning) && (
          <div className="flight-warning-banner">
            <AlertTriangle size={14} />
            {hud.stallWarning
              ? 'STALL — ADD THROTTLE / LOWER NOSE'
              : 'OVERSPEED — REDUCE THROTTLE'}
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Live 2nd-Order Telemetry Oscilloscope & Quick Actions */}
      <div className="hud-top-right">
        <div className="mini-scope-card">
          <div className="mini-scope-head">
            <span>PITCH θ(t) LIVE</span>
            <span>{hud.pitchDeg >= 0 ? `+${hud.pitchDeg}°` : `${hud.pitchDeg}°`}</span>
          </div>
          <canvas ref={scopeCanvasRef} width={178} height={58} className="mini-scope-canvas" />
        </div>

        <div className="hud-quick-actions">
          <button
            id="btn-flight-pause"
            className="hud-icon-btn"
            onClick={() => setPaused((p) => !p)}
            title="Pause / Resume (P)"
          >
            {paused ? <Play size={14} /> : <Pause size={14} />}
          </button>
          <button
            id="btn-flight-reset"
            className="hud-icon-btn"
            onClick={resetFlight}
            title="Restart Flight (R)"
          >
            <RotateCcw size={14} />
          </button>
          <button
            id="btn-flight-gust"
            className="hud-icon-btn"
            onClick={() => {
              gustPulseRef.current = 1.15;
            }}
            title="Test Wind Gust Impulse"
          >
            <Wind size={14} />
          </button>
          <button
            id="btn-flight-fullscreen"
            className="hud-icon-btn"
            onClick={toggleFullscreen}
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            id="btn-flight-hangar"
            className={`hud-nav-pill ${save.hangarUnlocked ? 'unlocked' : 'locked'}`}
            onClick={() => onNavigate('design')}
            disabled={!save.hangarUnlocked && !save.adminOverrides.unlockAllParams}
            title={
              save.hangarUnlocked
                ? 'Open Aircraft Design Lab'
                : 'Complete Level 1 test flight to unlock Design Lab'
            }
          >
            <Sliders size={14} />
            <span>{save.hangarUnlocked ? 'DESIGN LAB' : 'LAB LOCKED'}</span>
          </button>
        </div>
      </div>

      {/* BOTTOM-LEFT: Tactical Cyber-Vector Vertical THROTTLE Control (Option B!) */}
      <div className="control-throttle-wrap">
        <div
          ref={throttleTrackRef}
          id="throttle-slider"
          className="throttle-rail"
          onPointerDown={(e) => {
            e.preventDefault();
            draggingThrottleRef.current = true;
            updateThrottleFromClientY(e.clientY);
          }}
        >
          <div className="throttle-ticks">
            {[100, 75, 50, 25, 0].map((t) => (
              <span key={t} className="tick-mark" />
            ))}
          </div>
          <div className="throttle-glow-fill" style={{ height: `${hud.throttlePct}%` }} />
          <div className="throttle-thumb" style={{ bottom: `calc(${hud.throttlePct}% - 10px)` }} />
        </div>
        <div className="throttle-readout">
          <span className="ctrl-label">THROTTLE</span>
          <span className="ctrl-big-val">{hud.throttlePct}%</span>
          <span className="ctrl-key-hint">DRAG / W·S</span>
          <div className="throttle-presets">
            <button onClick={() => (simRef.current.throttleCmd = 0)}>IDLE</button>
            <button onClick={() => (simRef.current.throttleCmd = 0.65)}>CRZ</button>
            <button onClick={() => (simRef.current.throttleCmd = 1)}>MAX</button>
          </div>
        </div>
      </div>

      {/* BOTTOM-RIGHT: Tactical Cyber-Vector Circular PITCH / STICK Control (Option B!) */}
      <div className="control-pitch-wrap">
        <div className="pitch-header-tag">PITCH / STICK</div>
        <div
          ref={pitchPadRef}
          id="pitch-stick-pad"
          className="pitch-reticle"
          onPointerDown={(e) => {
            e.preventDefault();
            draggingPitchRef.current = true;
            updatePitchFromClientY(e.clientY);
          }}
        >
          <div className="reticle-ring-inner" />
          <div className="reticle-cross-h" />
          <div className="reticle-cross-v" />
          <span className="reticle-arrow up">▲ CLIMB</span>
          <span className="reticle-arrow down">▼ DIVE</span>
          <div
            className="pitch-puck"
            style={
              {
                '--pitch-cmd': hud.pitchCmd,
              } as React.CSSProperties
            }
          />
        </div>
        <div className="pitch-footer-hint">DRAG / ↑·↓ • {activeSpec.code}</div>
      </div>

      {/* POST-FLIGHT DEBRIEF / TELEMETRY MODAL */}
      {hud.result && (
        <div className="flight-modal-backdrop">
          <div className="flight-debrief-card">
            <div className="debrief-header">
              <div>
                <span className="debrief-kicker">
                  {mission.code} // {mission.destination.toUpperCase()}
                </span>
                <h2>
                  {hud.result.crashed
                    ? hud.result.tutorialComplete
                      ? 'TEST FLIGHT LOGGED — AIRFRAME UNSTABLE'
                      : 'LANDING INCIDENT'
                    : hud.result.hardLanding
                      ? 'ROUGH TOUCHDOWN — TELEMETRY CAPTURED'
                      : 'MISSION COMPLETE'}
                </h2>
              </div>
              <div className={`grade-badge grade-${hud.result.grade.toLowerCase()}`}>
                {hud.result.grade}
              </div>
            </div>

            <p className="debrief-feedback">{hud.result.feedback}</p>

            <div className="debrief-stats-grid">
              <div className="d-stat">
                <span>TOUCHDOWN SINK</span>
                <strong>{hud.result.touchdownSinkMs.toFixed(2)} m/s</strong>
              </div>
              <div className="d-stat">
                <span>PASSENGER COMFORT</span>
                <strong>{hud.result.avgComfort}%</strong>
              </div>
              <div className="d-stat">
                <span>FUEL REMAINING</span>
                <strong>{hud.result.fuelRemainingPct}%</strong>
              </div>
              <div className="d-stat">
                <span>SHORT-PERIOD ζ</span>
                <strong>{metrics.shortPeriod.zeta.toFixed(2)}</strong>
              </div>
            </div>

            <div className="debrief-coins-breakdown">
              <div className="coin-line">
                <span>Mission Base / Test Telemetry</span>
                <span>+{hud.result.baseCoins.toLocaleString()}</span>
              </div>
              {hud.result.smoothLandingBonus > 0 && (
                <div className="coin-line">
                  <span>Smooth Landing Bonus</span>
                  <span className="text-lime">+{hud.result.smoothLandingBonus.toLocaleString()}</span>
                </div>
              )}
              {hud.result.efficiencyBonus > 0 && (
                <div className="coin-line">
                  <span>Aero & Fuel Efficiency Bonus</span>
                  <span className="text-cyan">+{hud.result.efficiencyBonus.toLocaleString()}</span>
                </div>
              )}
              {hud.result.comfortBonus > 0 && (
                <div className="coin-line">
                  <span>Stability & Comfort Bonus</span>
                  <span className="text-cyan">+{hud.result.comfortBonus.toLocaleString()}</span>
                </div>
              )}
              {hud.result.contractBonus > 0 && (
                <div className="coin-line">
                  <span>Aviation Contracts Multiplier</span>
                  <span className="text-lime">+{hud.result.contractBonus.toLocaleString()}</span>
                </div>
              )}
              {hud.result.fleetIncome > 0 && (
                <div className="coin-line">
                  <span>Airline Fleet Route Income ({save.fleet.length} aircraft)</span>
                  <span className="text-gold">+{hud.result.fleetIncome.toLocaleString()}</span>
                </div>
              )}
              <div className="coin-line total">
                <span>TOTAL COINS EARNED</span>
                <span className="text-lime">+{hud.result.totalCoins.toLocaleString()} COINS</span>
              </div>
            </div>

            <div className="debrief-actions">
              <button
                id="btn-debrief-design"
                className="btn-cyber-lime"
                onClick={() => onNavigate('design')}
              >
                <Sliders size={16} />
                <span>
                  {hud.result.tutorialComplete ? 'OPEN DESIGN LAB (UNLOCKED!)' : 'TUNE IN DESIGN LAB'}
                </span>
              </button>
              <button id="btn-debrief-retry" className="btn-cyber-outline" onClick={resetFlight}>
                <RotateCcw size={16} />
                <span>FLY AGAIN</span>
              </button>
              {hud.result.success && nextMission && (
                <button
                  id="btn-debrief-next"
                  className="btn-cyber-coral"
                  onClick={() => onSelectMission(nextMission.id)}
                >
                  <span>NEXT: {nextMission.code}</span>
                  <ArrowRight size={16} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PAUSE OVERLAY */}
      {paused && !hud.result && (
        <div className="flight-modal-backdrop">
          <div className="pause-card">
            <Compass size={32} className="text-cyan" />
            <h3>FLIGHT SIM PAUSED</h3>
            <p>
              Use <strong>Throttle</strong> (bottom-left or W/S) to manage speed and{' '}
              <strong>Pitch Stick</strong> (bottom-right or ↑/↓) to climb, level out, and flare on touchdown.
            </p>
            <div className="debrief-actions">
              <button className="btn-cyber-lime" onClick={() => setPaused(false)}>
                RESUME
              </button>
              <button className="btn-cyber-outline" onClick={resetFlight}>
                RESTART
              </button>
              {save.hangarUnlocked && (
                <button className="btn-cyber-outline" onClick={() => onNavigate('design')}>
                  DESIGN LAB
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   TACTICAL CYBER-VECTOR FLIGHT CANVAS RENDERER (Option B Aesthetic!)
   ============================================================================ */

function renderFlightScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sim: FlightSimState,
  mission: MissionSpec,
  save: GameSaveState,
  metrics: AeroMetrics
): void {
  // Adaptive world-to-screen mapping for Desktop, Portrait Phone (e.g. S25 Ultra), and Landscape Phone:
  const isPortrait = w < h;
  const isShortLandscape = !isPortrait && h < 450;

  const pxPerM = isPortrait ? 0.42 : isShortLandscape ? 0.48 : 0.58;
  const groundBaseY = isPortrait ? h * 0.62 : isShortLandscape ? h * 0.80 : h * 0.78;
  const anchorFrac = isPortrait ? 0.42 : isShortLandscape ? 0.43 : 0.34;
  const altScale = isPortrait ? 0.46 : isShortLandscape ? 0.42 : 0.62;

  const camX = sim.x - (w * anchorFrac) / pxPerM;
  const camAlt = Math.max(0, sim.alt - (isShortLandscape ? 60 : 90));
  const worldToX = (wx: number) => (wx - camX) * pxPerM;
  const worldToY = (wAlt: number) => groundBaseY - (wAlt - camAlt) * altScale;

  // 1. Twilight Midnight-Navy to Sunset-Coral Sky Gradient (Option B!)
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, '#071226');
  skyGrad.addColorStop(0.32, '#132444');
  skyGrad.addColorStop(0.62, '#3c3158');
  skyGrad.addColorStop(0.80, '#b55f6b');
  skyGrad.addColorStop(1, '#e89b6e');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle stars + diagonal meteor streaks in upper twilight sky
  ctx.fillStyle = 'rgba(225, 245, 255, 0.72)';
  for (let i = 0; i < 34; i++) {
    const sx = ((i * 197 + 41 - camX * 0.015) % (w + 60) + (w + 60)) % (w + 60) - 30;
    const sy = ((i * 83 + 17) % Math.max(60, h * 0.38));
    const r = i % 5 === 0 ? 1.8 : 1.0;
    ctx.fillRect(sx, sy, r, r);
  }

  // Stylized cartoon-inked twilight clouds (parallax)
  const cloudShift = camX * 0.06;
  for (let i = 0; i < 7; i++) {
    const cx = (((i * 290 - cloudShift) % (w + 360)) + (w + 360)) % (w + 360) - 180;
    const cy = h * (0.16 + (i % 3) * 0.11) + camAlt * 0.08;
    drawCartoonCloud(ctx, cx, cy, 0.75 + (i % 3) * 0.25);
  }

  // 2. Distant Geometric Cyberpunk Skyline Silhouette (parallax, Option B coral/cyan/lime towers!)
  const horizonY = clamp(worldToY(0) - 6, h * 0.45, h + 180);
  drawCyberSkyline(ctx, w, horizonY, camX * 0.14);

  // 3. Shimmering Twilight Coastal Ocean below horizon
  if (horizonY < h) {
    const seaGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    seaGrad.addColorStop(0, '#1f3758');
    seaGrad.addColorStop(0.35, '#132842');
    seaGrad.addColorStop(1, '#081526');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    // Sunset water shimmer bands
    ctx.strokeStyle = 'rgba(244, 152, 118, 0.22)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      const sy = horizonY + 14 + i * 16;
      const sx = (((i * 150 - camX * 0.22) % (w + 200)) + (w + 200)) % (w + 200) - 100;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 90 + (i % 3) * 45, sy);
      ctx.stroke();
    }
  }

  // 4. Holographic Cruise Corridor & Approach Glide-Slope Markers
  const corrTopY = worldToY(mission.targetAltMax);
  const corrBotY = worldToY(mission.targetAltMin);
  const corrStartX = worldToX(sim.departureRunwayEndX + 250);
  const corrEndX = worldToX(sim.destRunwayStartX - 1150);

  if (corrEndX > 0 && corrStartX < w) {
    ctx.save();
    ctx.fillStyle = 'rgba(38, 232, 255, 0.06)';
    ctx.fillRect(corrStartX, corrTopY, corrEndX - corrStartX, corrBotY - corrTopY);
    ctx.strokeStyle = 'rgba(38, 232, 255, 0.34)';
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(corrStartX, corrTopY);
    ctx.lineTo(corrEndX, corrTopY);
    ctx.moveTo(corrStartX, corrBotY);
    ctx.lineTo(corrEndX, corrBotY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(38, 232, 255, 0.78)';
    ctx.fillText(
      `CRUISE CORRIDOR ${mission.targetAltMin}m – ${mission.targetAltMax}m`,
      Math.max(16, corrStartX + 12),
      corrTopY - 8
    );
    ctx.restore();
  }

  // Approach Glide-Slope Beacon Gates leading down to destination runway
  const destTouchX = sim.destRunwayStartX + 120;
  for (let g = 1; g <= 5; g++) {
    const gxWorld = destTouchX - g * 280;
    const gAlt = g * 58;
    const gx = worldToX(gxWorld);
    const gy = worldToY(gAlt);
    if (gx > -40 && gx < w + 40 && gy > -60 && gy < h + 60) {
      ctx.save();
      ctx.strokeStyle = g === 1 ? 'rgba(157, 255, 71, 0.85)' : 'rgba(38, 232, 255, 0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(gx - 8, gy - 24);
      ctx.lineTo(gx + 8, gy - 24);
      ctx.moveTo(gx, gy - 24);
      ctx.lineTo(gx, gy + 24);
      ctx.moveTo(gx - 8, gy + 24);
      ctx.lineTo(gx + 8, gy + 24);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 5. Departure Runway (Coastal Port 07) & Destination Skyport Deck
  const deckY = worldToY(0);
  drawRunwayDeck(
    ctx,
    worldToX(-80),
    worldToX(sim.departureRunwayEndX),
    deckY,
    mission.origin.toUpperCase(),
    true,
    sim.time
  );
  drawRunwayDeck(
    ctx,
    worldToX(sim.destRunwayStartX),
    worldToX(sim.destRunwayEndX),
    deckY,
    mission.destination.toUpperCase(),
    false,
    sim.time
  );

  // 6. Player Aircraft (Centered horizontally at worldToX(sim.x), animated & morphing!)
  const planeX = worldToX(sim.x);
  const planeY = worldToY(sim.alt) - (isShortLandscape ? 14 : 18);
  const planeScale = isPortrait
    ? clamp(w / 470, 0.72, 0.96)
    : isShortLandscape
      ? clamp(h / 410, 0.66, 0.90)
      : clamp(Math.min(w, h) / 680, 0.82, 1.25);

  // Ground shadow when close to runway
  if (sim.alt < 90) {
    const shScale = clamp(1 - sim.alt / 90, 0.2, 1);
    ctx.save();
    ctx.fillStyle = `rgba(4, 10, 18, ${0.42 * shScale})`;
    ctx.beginPath();
    ctx.ellipse(planeX, deckY + 2, 54 * planeScale * shScale, 7 * shScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawFlightAircraft({
    ctx,
    x: planeX,
    y: planeY,
    scale: planeScale,
    pitchRad: sim.pitch,
    classId: save.activeClassId,
    params: save.designsByClass[save.activeClassId],
    metrics,
    throttleNorm: sim.thrustNorm,
    pitchCmd: sim.pitchCmd,
    propAngle: sim.propAngle,
    gearCompression: sim.gearCompression,
    showGear: sim.alt < 75 || sim.onGround,
    showVectors: save.adminOverrides.showPhysicsVectors,
    alphaRad: sim.alpha,
    time: sim.time,
  });
}

function drawCartoonCloud(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const grad = ctx.createLinearGradient(0, -24, 0, 18);
  grad.addColorStop(0, '#f49c88');
  grad.addColorStop(0.55, '#995778');
  grad.addColorStop(1, '#3a2b52');
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#18142c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-62, 12);
  ctx.quadraticCurveTo(-68, -6, -42, -8);
  ctx.quadraticCurveTo(-32, -30, -4, -22);
  ctx.quadraticCurveTo(18, -36, 40, -14);
  ctx.quadraticCurveTo(68, -12, 62, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawCyberSkyline(
  ctx: CanvasRenderingContext2D,
  w: number,
  horizonY: number,
  scrollX: number
): void {
  const towers = [
    { w: 48, h: 120, accent: '#26e8ff' },
    { w: 34, h: 82, accent: '#9dff47' },
    { w: 62, h: 165, accent: '#ff4d79' },
    { w: 40, h: 95, accent: '#26e8ff' },
    { w: 54, h: 142, accent: '#9dff47' },
    { w: 36, h: 74, accent: '#ff4d79' },
    { w: 68, h: 185, accent: '#26e8ff' },
    { w: 44, h: 108, accent: '#ffc845' },
  ];
  const patternW = 540;
  const startIdx = Math.floor(scrollX / patternW) - 1;
  const endIdx = startIdx + Math.ceil(w / patternW) + 3;

  ctx.save();
  for (let rep = startIdx; rep <= endIdx; rep++) {
    let bx = rep * patternW - scrollX;
    for (let i = 0; i < towers.length; i++) {
      const t = towers[i];
      if (bx + t.w > -20 && bx < w + 20) {
        ctx.fillStyle = '#0d1c33';
        ctx.strokeStyle = '#060c16';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx, horizonY);
        ctx.lineTo(bx, horizonY - t.h);
        ctx.lineTo(bx + t.w * 0.72, horizonY - t.h - 10);
        ctx.lineTo(bx + t.w, horizonY - t.h + 4);
        ctx.lineTo(bx + t.w, horizonY);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Neon vertical edge strip
        ctx.strokeStyle = t.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx + t.w - 4, horizonY - t.h + 10);
        ctx.lineTo(bx + t.w - 4, horizonY - 8);
        ctx.stroke();
      }
      bx += t.w + 18;
    }
  }
  ctx.restore();
}

function drawRunwayDeck(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  label: string,
  hasTower: boolean,
  time: number
): void {
  if (x2 < -100 || x1 > ctx.canvas.width + 200) return;

  ctx.save();
  // Elevated concrete/steel cyber-skyport deck slab
  ctx.fillStyle = '#1b2b42';
  ctx.strokeStyle = '#060c16';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.rect(x1, y, x2 - x1, 22);
  ctx.fill();
  ctx.stroke();

  // Support piers into ocean
  ctx.fillStyle = '#0f1c2e';
  for (let px = x1 + 40; px < x2 - 20; px += 120) {
    ctx.fillRect(px, y + 22, 18, 220);
    ctx.strokeRect(px, y + 22, 18, 220);
  }

  // Runway surface centerline dashes
  ctx.strokeStyle = '#d9eeff';
  ctx.lineWidth = 3;
  ctx.setLineDash([22, 18]);
  ctx.beginPath();
  ctx.moveTo(x1 + 32, y + 9);
  ctx.lineTo(x2 - 32, y + 9);
  ctx.stroke();
  ctx.setLineDash([]);

  // Animated neon runway edge lights (lime for landing threshold, cyan along deck)
  const pulse = 0.65 + 0.35 * Math.sin(time * 6);
  for (let lx = x1 + 14; lx <= x2 - 14; lx += 58) {
    const isThreshold = lx < x1 + 90;
    ctx.fillStyle = isThreshold
      ? `rgba(157, 255, 71, ${pulse})`
      : 'rgba(38, 232, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(lx, y + 2, isThreshold ? 4 : 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Coastal Port Control Tower silhouette
  const towerX = hasTower ? x1 + 170 : x2 - 160;
  ctx.fillStyle = '#1e324d';
  ctx.strokeStyle = '#060c16';
  ctx.lineWidth = 2.2;
  ctx.fillRect(towerX - 14, y - 72, 28, 72);
  ctx.strokeRect(towerX - 14, y - 72, 28, 72);
  ctx.fillStyle = '#2d4769';
  ctx.beginPath();
  ctx.roundRect(towerX - 28, y - 96, 56, 26, 5);
  ctx.fill();
  ctx.stroke();
  // Glowing neon control room glass
  ctx.fillStyle = '#26e8ff';
  ctx.fillRect(towerX - 22, y - 90, 44, 10);
  // Coral beacon on tower spire
  ctx.strokeStyle = '#9bb5cf';
  ctx.beginPath();
  ctx.moveTo(towerX, y - 96);
  ctx.lineTo(towerX, y - 118);
  ctx.stroke();
  ctx.fillStyle = '#ff4d79';
  ctx.beginPath();
  ctx.arc(towerX, y - 120, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Deck signage
  ctx.font = '700 12px "Chakra Petch", sans-serif';
  ctx.fillStyle = '#9dff47';
  ctx.fillText(label, hasTower ? x1 + 22 : x1 + 24, y - 12);
  ctx.restore();
}

function renderMiniScope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sim: FlightSimState,
  metrics: AeroMetrics
): void {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(7, 17, 30, 0.72)';
  ctx.fillRect(0, 0, w, h);

  // Grid
  ctx.strokeStyle = 'rgba(38, 232, 255, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  for (let gx = 30; gx < w; gx += 30) {
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, h);
  }
  ctx.stroke();

  const hist = sim.history;
  if (hist.length < 2) return;

  // Pitch trace
  const color =
    metrics.shortPeriod.zeta < 0.38
      ? '#ff4d79'
      : metrics.shortPeriod.zeta <= 1.05
        ? '#9dff47'
        : '#26e8ff';
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < hist.length; i++) {
    const px = (i / (hist.length - 1)) * w;
    const py = h / 2 - clamp(hist[i].pitchDeg / 28, -1, 1) * (h * 0.44);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // Command reference trace (cyan dashed)
  ctx.strokeStyle = 'rgba(38, 232, 255, 0.6)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i < hist.length; i++) {
    const px = (i / (hist.length - 1)) * w;
    const py = h / 2 - hist[i].pitchCmd * (h * 0.36);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}
