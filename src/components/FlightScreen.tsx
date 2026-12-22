import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  Coins,
  Compass,
  Flame,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  OctagonAlert,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AeroMetrics,
  FlightResult,
  GameSaveState,
  GameTab,
  MissionSpec,
} from '../types/game';
import { AIRCRAFT_CLASSES } from '../sim/aircraftCatalog';
import { clamp, computeAeroMetrics } from '../sim/flightDynamics';
import {
  createFlightSimState,
  executeGoAround,
  FlightSimState,
  stepFlightSim,
} from '../sim/flightEngine';
import { drawFlightAircraft } from '../render/aircraftDraw';
import { soundEngine } from '../audio/soundEngine';

interface FlightScreenProps {
  save: GameSaveState;
  missions: MissionSpec[];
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
  vyMs: number;
  fuelPct: number;
  throttlePct: number;
  pitchCmd: number;
  brakeActive: boolean;
  goAroundAvailable: boolean;
  phase: FlightSimState['phase'];
  progressPct: number;
  distToDestM: number;
  stallWarning: boolean;
  overspeedWarning: boolean;
  onGround: boolean;
  inWindBand: boolean;
  combo: number;
  ringsCollected: number;
  ringsTotal: number;
  ringCoins: number;
  result: FlightResult | null;
}

const MIN_ZOOM = 0.55;
const MAX_ZOOM = 1.85;

export const FlightScreen: React.FC<FlightScreenProps> = ({
  save,
  missions,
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
  const holdingBrakeBtnRef = useRef(false);
  const reportedResultRef = useRef(false);
  const gustPulseRef = useRef(0);

  // Smooth camera zoom (controls stay 100% fixed on screen!)
  const targetZoomRef = useRef(1.0);
  const currentZoomRef = useRef(1.0);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef(1.0);

  const [zoomUi, setZoomUi] = useState(1.0);
  const [paused, setPaused] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [showProHud, setShowProHud] = useState(false);

  const setZoomTarget = useCallback((next: number) => {
    const clamped = clamp(Number(next.toFixed(2)), MIN_ZOOM, MAX_ZOOM);
    targetZoomRef.current = clamped;
    setZoomUi(clamped);
  }, []);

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

  useEffect(() => {
    return () => {
      soundEngine.stopEngine();
    };
  }, []);

  const [hud, setHud] = useState<HudSnapshot>(() => ({
    altM: 0,
    iasKt: 0,
    pitchDeg: 0,
    vyMs: 0,
    fuelPct: 100,
    throttlePct: 0,
    pitchCmd: 0,
    brakeActive: false,
    goAroundAvailable: false,
    phase: 'TAKEOFF',
    progressPct: 0,
    distToDestM: mission.distanceM + 640,
    stallWarning: false,
    overspeedWarning: false,
    onGround: true,
    inWindBand: false,
    combo: 0,
    ringsCollected: 0,
    ringsTotal: simRef.current.rings.length,
    ringCoins: 0,
    result: null,
  }));

  const activeParams = save.designsByClass[save.activeClassId];
  const activeSpec = AIRCRAFT_CLASSES[save.activeClassId];
  const metrics = useMemo(
    () => computeAeroMetrics(save.activeClassId, activeParams, save.adminOverrides),
    [save.activeClassId, activeParams, save.adminOverrides]
  );

  const resetFlight = useCallback(() => {
    soundEngine.stopEngine();
    holdingBrakeBtnRef.current = false;
    simRef.current = createFlightSimState(save.activeClassId, mission);
    reportedResultRef.current = false;
    setPaused(false);
    setHud({
      altM: 0,
      iasKt: 0,
      pitchDeg: 0,
      vyMs: 0,
      fuelPct: 100,
      throttlePct: 0,
      pitchCmd: 0,
      brakeActive: false,
      goAroundAvailable: false,
      phase: 'TAKEOFF',
      progressPct: 0,
      distToDestM: simRef.current.destRunwayStartX - simRef.current.x,
      stallWarning: false,
      overspeedWarning: false,
      onGround: true,
      inWindBand: false,
      combo: 0,
      ringsCollected: 0,
      ringsTotal: simRef.current.rings.length,
      ringCoins: 0,
      result: null,
    });
  }, [save.activeClassId, mission]);

  useEffect(() => {
    resetFlight();
  }, [resetFlight, activeParams]);

  // Keyboard bindings (W/S throttle, INVERTED Flight Yoke ArrowDown=CLIMB / ArrowUp=DIVE, B brake, +/- zoom)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'Space', ' '].includes(e.key)) {
        e.preventDefault();
      }
      soundEngine.unlock();
      const k = e.key.toLowerCase();
      keysRef.current.add(k);
      if (k === 'r' && !e.metaKey && !e.ctrlKey) {
        resetFlight();
      }
      if (k === 'p') {
        setPaused((prev) => !prev);
      }
      if (k === 'g' && simRef.current.goAroundAvailable) {
        executeGoAround(simRef.current, metrics);
      }
      if (e.key === '+' || e.key === '=') {
        setZoomTarget(targetZoomRef.current + 0.15);
      }
      if (e.key === '-' || e.key === '_') {
        setZoomTarget(targetZoomRef.current - 0.15);
      }
      if (
        e.key === ' ' &&
        simRef.current.onGround &&
        simRef.current.throttleCmd < 0.2 &&
        !simRef.current.touchdownRecorded
      ) {
        simRef.current.throttleCmd = 0.92;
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
  }, [resetFlight, metrics, setZoomTarget]);

  // Mouse wheel & two-finger pinch zoom directly on the flight canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.12 : -0.12;
      setZoomTarget(targetZoomRef.current + delta);
    };

    const getTouchDist = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        pinchStartDistRef.current = getTouchDist(e.touches[0], e.touches[1]);
        pinchStartZoomRef.current = targetZoomRef.current;
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDistRef.current) {
        e.preventDefault();
        const dist = getTouchDist(e.touches[0], e.touches[1]);
        const ratio = dist / Math.max(10, pinchStartDistRef.current);
        setZoomTarget(pinchStartZoomRef.current * ratio);
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartDistRef.current = null;
      }
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('touchstart', onTouchStart, { passive: true });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);
    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
    };
  }, [setZoomTarget]);

  const updateThrottleFromClientY = useCallback((clientY: number) => {
    const el = throttleTrackRef.current;
    if (!el) return;
    soundEngine.unlock();
    const rect = el.getBoundingClientRect();
    const norm = clamp(1 - (clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    simRef.current.throttleCmd = norm;
  }, []);

  // INVERTED FLIGHT YOKE PITCH STICK:
  // Pulling stick DOWN (clientY > centerY) => pitchCmd > 0 => NOSE UP / CLIMB!
  // Pushing stick UP (clientY < centerY) => pitchCmd < 0 => NOSE DOWN / DIVE!
  const updatePitchFromClientY = useCallback((clientY: number) => {
    const el = pitchPadRef.current;
    if (!el) return;
    soundEngine.unlock();
    const rect = el.getBoundingClientRect();
    const centerY = rect.top + rect.height / 2;
    const norm = clamp((clientY - centerY) / (rect.height * 0.42), -1, 1);
    simRef.current.pitchCmd = norm;
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (draggingThrottleRef.current) updateThrottleFromClientY(e.clientY);
      if (draggingPitchRef.current) updatePitchFromClientY(e.clientY);
    };
    const onPointerUp = () => {
      draggingThrottleRef.current = false;
      holdingBrakeBtnRef.current = false;
      if (draggingPitchRef.current) {
        draggingPitchRef.current = false;
        simRef.current.pitchCmd = 0;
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

  // 60 FPS Simulation & Juicy Fullscreen Camera-Zoom Renderer
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudTimer = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const sim = simRef.current;

      // Smooth spring zoom interpolation
      currentZoomRef.current += (targetZoomRef.current - currentZoomRef.current) * Math.min(1, 10 * dt);

      if (!paused) {
        if (sim.phase !== 'COMPLETE' && sim.phase !== 'CRASHED') {
          const keys = keysRef.current;
          if (keys.has('w')) sim.throttleCmd = clamp(sim.throttleCmd + 0.72 * dt, 0, 1);
          if (keys.has('s')) sim.throttleCmd = clamp(sim.throttleCmd - 0.72 * dt, 0, 1);
          sim.brakeActive = holdingBrakeBtnRef.current || keys.has('b');
          if (!draggingPitchRef.current) {
            // INVERTED flight yoke keyboard: ArrowDown = PULL/CLIMB (+0.9), ArrowUp = PUSH/DIVE (-0.9)
            let targetPitch = 0;
            if (keys.has('arrowdown')) targetPitch += 0.9;
            if (keys.has('arrowup')) targetPitch -= 0.9;
            sim.pitchCmd += (targetPitch - sim.pitchCmd) * Math.min(1, 14 * dt);
          }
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
          const totalTrip = Math.max(1, sim.destRunwayStartX - 100);
          setHud({
            altM: Math.max(0, Math.round(sim.alt)),
            iasKt: Math.round(sim.speed * 1.94384),
            pitchDeg: Number(((sim.pitch * 180) / Math.PI).toFixed(1)),
            vyMs: Number(sim.vy.toFixed(1)),
            fuelPct: Math.round((sim.fuelKg / Math.max(1, sim.fuelMaxKg)) * 100),
            throttlePct: Math.round(sim.throttleCmd * 100),
            pitchCmd: sim.pitchCmd,
            brakeActive: sim.brakeActive,
            goAroundAvailable: sim.goAroundAvailable,
            phase: sim.phase,
            progressPct: clamp(((sim.x - 100) / totalTrip) * 100, 0, 100),
            distToDestM: Math.max(0, Math.round(sim.destRunwayStartX - sim.x)),
            stallWarning: sim.stallWarning,
            overspeedWarning: sim.overspeedWarning,
            onGround: sim.onGround,
            inWindBand: sim.inWindBand,
            combo: sim.combo,
            ringsCollected: sim.ringsCollected,
            ringsTotal: sim.rings.length,
            ringCoins: sim.ringCoins,
            result: sim.result,
          });
          onLiveStateChange?.(sim, liveMetrics);
        }
      } else {
        soundEngine.stopEngine();
      }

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
          renderFlightScene(
            ctx,
            rect.width,
            rect.height,
            sim,
            mission,
            save,
            metrics,
            showProHud,
            currentZoomRef.current
          );
          ctx.restore();
        }
      }

      const scope = scopeCanvasRef.current;
      if (scope && showProHud) {
        const ctx = scope.getContext('2d');
        if (ctx) {
          renderMiniScope(ctx, scope.width, scope.height, sim, metrics);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [paused, save, activeParams, mission, metrics, showProHud, onFlightComplete, onLiveStateChange]);

  const dynamicPrompt = useMemo(() => {
    if (hud.onGround && !hud.result) {
      if (hud.phase === 'ROLLOUT') return 'HOLD BRAKE TO STOP ON DECK!';
      if (hud.iasKt < Math.round(metrics.stallSpeedKt * 0.8)) {
        return 'PUSH THROTTLE UP TO ACCELERATE!';
      }
      return 'PULL PITCH ▼ DOWN TO LIFT OFF!';
    }
    if (hud.goAroundAvailable) {
      return 'OVERSHOT RUNWAY — TAP GO-AROUND ↻ OR FLY ON TO LOOP!';
    }
    if (hud.phase === 'APPROACH') {
      return 'HOLD AIRBRAKE TO SLOW DOWN & LAND ON GREEN ×2.5 DECK!';
    }
    if (hud.inWindBand) {
      return 'WIND GUST ZONE — STEADY YOUR PITCH!';
    }
    return 'FLY THROUGH NEON RINGS FOR COMBO COINS!';
  }, [hud, metrics.stallSpeedKt]);

  const showQuickLaunch =
    hud.onGround && hud.phase === 'TAKEOFF' && hud.throttlePct === 0 && hud.iasKt === 0 && !hud.result;

  const canOpenLab = save.hangarUnlocked || save.adminOverrides.unlockAllParams;
  const curIdx = missions.findIndex((m) => m.id === mission.id);
  const nextMission = curIdx >= 0 && curIdx < missions.length - 1 ? missions[curIdx + 1] : undefined;

  return (
    <div className="flight-screen fullscreen-flight">
      <canvas ref={canvasRef} className="flight-canvas" />

      {/* TOP-LEFT: Floating Compact Navigation Pills (Replaces Top Header Bar in Fullscreen Flight!) */}
      <div className="flight-floating-nav">
        <button
          id="btn-flight-map"
          className="flt-nav-chip"
          onClick={() => {
            soundEngine.playUiClick();
            onNavigate('map');
          }}
          title="Open Level Map"
        >
          <MapIcon size={13} />
          <span>MAP</span>
        </button>
        {canOpenLab && (
          <>
            <button
              id="btn-flight-design"
              className="flt-nav-chip lime-chip"
              onClick={() => {
                soundEngine.playUiClick();
                onNavigate('design');
              }}
              title="Open Aircraft Design Lab"
            >
              <Sliders size={13} />
              <span>LAB</span>
            </button>
            <button
              id="btn-flight-fleet"
              className={`flt-nav-chip ${save.airlineVaultCoins > 0 ? 'gold-chip' : ''}`}
              onClick={() => {
                soundEngine.playUiClick();
                onNavigate('fleet');
              }}
              title="Open Airline Fleet"
            >
              <Building2 size={13} />
              <span>{save.airlineVaultCoins > 0 ? '+$' : 'FLEET'}</span>
            </button>
          </>
        )}
        <div className="flt-coin-pill">
          <Coins size={12} className="icon-gold" />
          <span>${save.coins.toLocaleString()}</span>
        </div>
        <div className="fuel-slim-bar flt-fuel-pill" title={`Fuel ${hud.fuelPct}%`}>
          <div className="fuel-slim-fill" style={{ width: `${hud.fuelPct}%` }} />
          <span>{hud.fuelPct}%</span>
        </div>
      </div>

      {/* TOP-CENTER: Clean Action-First Telemetry Strip */}
      <div className="hud-top-center">
        <div className="hud-telemetry-bar">
          <div className="tel-item">
            <span className="tel-label">ALT</span>
            <span className="tel-val">{hud.altM}m</span>
          </div>
          <div className="tel-divider" />
          <div className="tel-item">
            <span className="tel-label">SPD</span>
            <span className={`tel-val ${hud.brakeActive ? 'text-coral' : ''}`}>
              {hud.iasKt} KT
            </span>
          </div>
          <div className="tel-divider" />
          <div className="tel-item">
            <span className="tel-label">RINGS</span>
            <span className="tel-val text-cyan">
              {hud.ringsCollected}/{hud.ringsTotal}
            </span>
          </div>
          <div className="tel-divider" />
          <div className="tel-item">
            <span className="tel-label">RUN</span>
            <span className="tel-val text-lime">+{hud.ringCoins}</span>
          </div>
        </div>

        {/* Route Progress Bar */}
        <div className="route-progress-strip">
          <span className="route-origin-label">{mission.code}</span>
          <div className="route-track">
            <div className="route-fill" style={{ width: `${hud.progressPct}%` }} />
            <div className="route-plane-dot" style={{ left: `${hud.progressPct}%` }} />
          </div>
          <span>
            {hud.distToDestM > 0 ? `${(hud.distToDestM / 1000).toFixed(1)} km` : 'DECK'}
          </span>
        </div>

        <div className="hud-status-row">
          {hud.combo >= 2 && (
            <div className="combo-streak-pill">
              <Flame size={13} />
              <span>COMBO ×{hud.combo}</span>
            </div>
          )}
          <div className={`action-prompt-pill ${hud.inWindBand || hud.brakeActive ? 'prompt-wind' : ''}`}>
            {hud.brakeActive
              ? hud.onGround
                ? 'BRAKES & REVERSE THRUST ACTIVE!'
                : 'AIRBRAKE DEPLOYED — SHEDDING SPEED'
              : dynamicPrompt}
          </div>
        </div>

        {hud.goAroundAvailable && !hud.result && (
          <button
            id="btn-go-around"
            className="btn-go-around-pill"
            onClick={() => executeGoAround(simRef.current, metrics)}
          >
            <RefreshCw size={14} />
            <span>GO-AROUND ↻ RETURN TO APPROACH</span>
          </button>
        )}

        {(hud.stallWarning || hud.overspeedWarning) && (
          <div className="flight-warning-banner">
            <AlertTriangle size={14} />
            {hud.stallWarning ? 'STALL — ADD THROTTLE / PUSH STICK UP' : 'OVERSPEED — HOLD AIRBRAKE'}
          </div>
        )}
      </div>

      {/* TOP-RIGHT: Sound, Pro HUD, Pause, Reset, Fullscreen + Fixed Camera Zoom Bar */}
      <div className="hud-top-right">
        <div className="hud-quick-actions">
          <button
            id="btn-flight-sound"
            className="hud-icon-btn"
            onClick={() => setMuted(soundEngine.toggleMute())}
            title={muted ? 'Unmute Sound' : 'Mute Sound'}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            id="btn-flight-prohud"
            className={`hud-icon-btn ${showProHud ? 'active-cyan' : ''}`}
            onClick={() => {
              soundEngine.playUiClick();
              setShowProHud((v) => !v);
            }}
            title="Toggle Live Pitch Oscilloscope"
          >
            <Activity size={14} />
          </button>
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
            id="btn-flight-fullscreen"
            className={`hud-icon-btn ${isFullscreen ? 'active-cyan' : ''}`}
            onClick={toggleFullscreen}
            title="Toggle Browser Fullscreen"
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        </div>

        {/* Fixed Camera Zoom Controls (Controls stay fixed while aircraft/world zooms!) */}
        <div className="zoom-control-bar" aria-label="Camera Zoom">
          <button
            id="btn-zoom-out"
            className="zoom-btn"
            onClick={() => {
              soundEngine.playUiClick();
              setZoomTarget(targetZoomRef.current - 0.2);
            }}
            title="Zoom Out (-)"
          >
            <ZoomOut size={13} />
          </button>
          <button
            id="btn-zoom-reset"
            className="zoom-readout-btn"
            onClick={() => {
              soundEngine.playUiClick();
              setZoomTarget(1.0);
            }}
            title="Reset Zoom to 1.0×"
          >
            {zoomUi.toFixed(1)}×
          </button>
          <button
            id="btn-zoom-in"
            className="zoom-btn"
            onClick={() => {
              soundEngine.playUiClick();
              setZoomTarget(targetZoomRef.current + 0.2);
            }}
            title="Zoom In (+)"
          >
            <ZoomIn size={13} />
          </button>
        </div>

        {showProHud && (
          <div className="mini-scope-card pro-visible">
            <div className="mini-scope-head">
              <span>PITCH θ(t) • ζ={metrics.shortPeriod.zeta.toFixed(2)}</span>
              <span>{hud.pitchDeg >= 0 ? `+${hud.pitchDeg}°` : `${hud.pitchDeg}°`}</span>
            </div>
            <canvas ref={scopeCanvasRef} width={186} height={58} className="mini-scope-canvas" />
          </div>
        )}
      </div>

      {/* INSTANT 1-TAP TAKEOFF LAUNCHER */}
      {showQuickLaunch && (
        <div className="quick-launch-banner">
          <div className="ql-title">
            <Sparkles size={15} className="text-lime" />
            <span>
              {mission.code}: {mission.title}
            </span>
          </div>
          {mission.id === 1 && !save.hangarUnlocked && (
            <p className="ql-note">
              Pull Pitch <strong>▼ DOWN</strong> to climb, push <strong>▲ UP</strong> to dive, hold{' '}
              <strong>AIRBRAKE</strong> to slow down & land on the <strong className="text-lime">Green Deck</strong>!
            </p>
          )}
          <button
            id="btn-quick-launch"
            className="btn-quick-launch"
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playUpgrade();
              simRef.current.throttleCmd = 0.92;
            }}
          >
            <Flame size={16} />
            <span>IGNITE ENGINES & TAKE OFF!</span>
          </button>
        </div>
      )}

      {/* BOTTOM-LEFT: Fixed Vertical THROTTLE + Tactile AIRBRAKE / WHEEL BRAKE */}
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
          <span className="ctrl-key-hint">W·S / B BRAKE</span>
          <div className="throttle-presets">
            <button
              onClick={() => {
                soundEngine.unlock();
                simRef.current.throttleCmd = 0;
              }}
            >
              IDLE
            </button>
            <button
              onClick={() => {
                soundEngine.unlock();
                simRef.current.throttleCmd = 0.6;
              }}
            >
              CRZ
            </button>
            <button
              onClick={() => {
                soundEngine.unlock();
                simRef.current.throttleCmd = 1;
              }}
            >
              MAX
            </button>
          </div>

          <button
            id="btn-brake-hold"
            className={`btn-brake-hold ${hud.brakeActive ? 'active' : ''} ${
              hud.phase === 'ROLLOUT' || hud.phase === 'APPROACH' ? 'highlight' : ''
            }`}
            onPointerDown={(e) => {
              e.preventDefault();
              soundEngine.unlock();
              holdingBrakeBtnRef.current = true;
            }}
            onPointerUp={() => {
              holdingBrakeBtnRef.current = false;
            }}
            onPointerLeave={() => {
              holdingBrakeBtnRef.current = false;
            }}
            onPointerCancel={() => {
              holdingBrakeBtnRef.current = false;
            }}
          >
            <OctagonAlert size={13} />
            <span>{hud.onGround ? 'HOLD BRAKE' : 'AIRBRAKE'}</span>
          </button>
        </div>
      </div>

      {/* BOTTOM-RIGHT: Fixed Circular INVERTED FLIGHT-YOKE PITCH STICK */}
      <div className="control-pitch-wrap">
        <div className="pitch-header-tag">PITCH YOKE</div>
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
          <span className="reticle-arrow up">▲ DIVE</span>
          <span className="reticle-arrow down">▼ CLIMB</span>
          <div
            className="pitch-puck pitch-puck-inverted"
            style={{ '--pitch-cmd': hud.pitchCmd } as React.CSSProperties}
          />
        </div>
        <div className="pitch-footer-hint">PULL ▼ CLIMB • {activeSpec.code}</div>
      </div>

      {/* END-OF-LEVEL SUMMARY MODAL */}
      {hud.result && (
        <div className="flight-modal-backdrop">
          <div className="flight-debrief-card">
            <div className="debrief-header">
              <div>
                <span className="debrief-kicker">
                  {mission.code} // {mission.origin.toUpperCase()} → {mission.destination.toUpperCase()}
                </span>
                <h2>
                  {hud.result.crashed
                    ? hud.result.tutorialComplete
                      ? 'TEST DATA LOGGED — HANGAR UNLOCKED!'
                      : 'LANDING INCIDENT — TRY AGAIN!'
                    : hud.result.landingZone === 'PERFECT' && !hud.result.hardLanding
                      ? 'BUTTER PERFECT LANDING! ×2.5'
                      : hud.result.hardLanding
                        ? 'BOUNCY TOUCHDOWN!'
                        : 'LEVEL COMPLETE!'}
                </h2>
                <div className="debrief-stars-row" aria-label={`${hud.result.stars} out of 3 stars`}>
                  {[1, 2, 3].map((n) => (
                    <Star
                      key={n}
                      size={20}
                      className={hud.result && hud.result.stars >= n ? 'icon-gold' : 'star-dim'}
                      fill={hud.result && hud.result.stars >= n ? 'currentColor' : 'none'}
                    />
                  ))}
                </div>
              </div>
              <div className={`grade-badge grade-${hud.result.grade.toLowerCase()}`}>
                {hud.result.grade}
              </div>
            </div>

            <p className="debrief-feedback">{hud.result.feedback}</p>

            <div className="debrief-stats-grid">
              <div className="d-stat">
                <span>RINGS</span>
                <strong className="text-cyan">
                  {hud.result.ringsCollected}/{hud.result.ringsTotal}
                </strong>
              </div>
              <div className="d-stat">
                <span>MAX COMBO</span>
                <strong className="text-amber">×{Math.max(1, hud.result.maxCombo)}</strong>
              </div>
              <div className="d-stat">
                <span>DECK ZONE</span>
                <strong className={hud.result.landingZone === 'PERFECT' ? 'text-lime' : ''}>
                  {hud.result.landingZone}
                </strong>
              </div>
              <div className="d-stat">
                <span>SINK RATE</span>
                <strong>{hud.result.touchdownSinkMs.toFixed(1)} m/s</strong>
              </div>
            </div>

            <div className="debrief-coins-breakdown">
              <div className="coin-line">
                <span>Mission / Test Telemetry</span>
                <span>+{hud.result.baseCoins.toLocaleString()}</span>
              </div>
              {hud.result.ringCoins > 0 && (
                <div className="coin-line">
                  <span>Sky Coin Rings & Combo Streak</span>
                  <span className="text-amber">+{hud.result.ringCoins.toLocaleString()}</span>
                </div>
              )}
              {hud.result.smoothLandingBonus > 0 && (
                <div className="coin-line">
                  <span>Precision Deck & Smooth Flare</span>
                  <span className="text-lime">+{hud.result.smoothLandingBonus.toLocaleString()}</span>
                </div>
              )}
              {hud.result.efficiencyBonus > 0 && (
                <div className="coin-line">
                  <span>Aero Efficiency & Fuel Bonus</span>
                  <span className="text-cyan">+{hud.result.efficiencyBonus.toLocaleString()}</span>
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
                  <span>Airline Fleet Revenue ({save.fleet.length} planes)</span>
                  <span className="text-gold">+{hud.result.fleetIncome.toLocaleString()}</span>
                </div>
              )}
              <div className="coin-line total">
                <span>TOTAL EARNED</span>
                <span className="text-lime">+{hud.result.totalCoins.toLocaleString()} COINS</span>
              </div>
            </div>

            <div className="debrief-actions">
              <button id="btn-debrief-retry" className="btn-cyber-outline" onClick={resetFlight}>
                <RotateCcw size={15} />
                <span>RESTART</span>
              </button>
              <button
                id="btn-debrief-map"
                className="btn-cyber-outline"
                onClick={() => {
                  soundEngine.playUiClick();
                  onNavigate('map');
                }}
              >
                <MapIcon size={15} />
                <span>LEVEL MAP</span>
              </button>
              <button
                id="btn-debrief-design"
                className={hud.result.tutorialComplete ? 'btn-cyber-lime' : 'btn-cyber-outline'}
                onClick={() => {
                  soundEngine.playUiClick();
                  onNavigate('design');
                }}
              >
                <Sliders size={15} />
                <span>{hud.result.tutorialComplete ? 'TUNE PLANE!' : 'HANGAR'}</span>
              </button>
              {(hud.result.success || hud.result.tutorialComplete) && nextMission && (
                <button
                  id="btn-debrief-next"
                  className={hud.result.tutorialComplete ? 'btn-cyber-coral' : 'btn-cyber-lime'}
                  onClick={() => {
                    soundEngine.playUpgrade();
                    onSelectMission(nextMission.id);
                  }}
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
            <h3>FLIGHT PAUSED</h3>
            <p>
              <strong>PULL Pitch ▼</strong> to climb, <strong>PUSH ▲</strong> to dive, hold{' '}
              <strong>AIRBRAKE / BRAKE</strong> to slow down & stop on the green deck. Pinch or use{' '}
              <strong>+/−</strong> to zoom!
            </p>
            <div className="debrief-actions">
              <button className="btn-cyber-lime" onClick={() => setPaused(false)}>
                RESUME
              </button>
              <button className="btn-cyber-outline" onClick={resetFlight}>
                RESTART
              </button>
              <button className="btn-cyber-outline" onClick={() => onNavigate('map')}>
                LEVEL MAP
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   FULLSCREEN HIGH-SPEED ZOOMABLE FLIGHT CANVAS RENDERER
   ============================================================================ */

function renderFlightScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sim: FlightSimState,
  mission: MissionSpec,
  save: GameSaveState,
  metrics: AeroMetrics,
  showProHud: boolean,
  zoom: number
): void {
  const isPortrait = w < h;
  const isShortLandscape = !isPortrait && h < 450;

  // Higher baseline visual scale + smooth Zoom multiplier -> thrilling speed feel & crisp close-ups!
  const basePxPerM = isPortrait ? 0.62 : isShortLandscape ? 0.68 : 0.86;
  const baseAltScale = isPortrait ? 0.64 : isShortLandscape ? 0.58 : 0.86;
  const pxPerM = basePxPerM * zoom;
  const altScale = baseAltScale * zoom;

  const anchorFrac = isPortrait ? 0.42 : isShortLandscape ? 0.43 : 0.35;
  const planeScreenAnchorY = isPortrait ? h * 0.56 : isShortLandscape ? h * 0.68 : h * 0.62;
  const groundRestY = isPortrait ? h * 0.62 : isShortLandscape ? h * 0.80 : h * 0.78;

  // Smooth camera vertical lock centered on the aircraft when airborne so zooming stays locked on the plane!
  const camAlt = Math.max(0, sim.alt - (groundRestY - planeScreenAnchorY) / Math.max(0.2, altScale));

  const shakeX = sim.screenShake > 0.1 ? (Math.random() - 0.5) * sim.screenShake : 0;
  const shakeY = sim.screenShake > 0.1 ? (Math.random() - 0.5) * sim.screenShake : 0;

  ctx.save();
  ctx.translate(shakeX, shakeY);

  const camX = sim.x - (w * anchorFrac) / pxPerM;
  const worldToX = (wx: number) => (wx - camX) * pxPerM;
  const worldToY = (wAlt: number) => groundRestY - (wAlt - camAlt) * altScale;

  // 1. Twilight Midnight-Navy to Sunset-Coral Sky Gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, '#071226');
  skyGrad.addColorStop(0.32, '#132444');
  skyGrad.addColorStop(0.62, '#3c3158');
  skyGrad.addColorStop(0.80, '#b55f6b');
  skyGrad.addColorStop(1, '#e89b6e');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-20, -20, w + 40, h + 40);

  if (sim.boostFlash > 0.02) {
    ctx.fillStyle = `rgba(38, 232, 255, ${sim.boostFlash * 0.12})`;
    ctx.fillRect(0, 0, w, h);
  }

  // Stars
  ctx.fillStyle = 'rgba(225, 245, 255, 0.72)';
  for (let i = 0; i < 36; i++) {
    const sx = (((i * 197 + 41 - camX * 0.025) % (w + 60)) + (w + 60)) % (w + 60) - 30;
    const sy = (i * 83 + 17) % Math.max(60, h * 0.38);
    ctx.fillRect(sx, sy, i % 5 === 0 ? 1.8 : 1.0, i % 5 === 0 ? 1.8 : 1.0);
  }

  // Faster Parallax Clouds for crisp speed feel!
  const cloudShift = camX * 0.13 * Math.sqrt(zoom);
  for (let i = 0; i < 7; i++) {
    const cx = (((i * 290 - cloudShift) % (w + 360)) + (w + 360)) % (w + 360) - 180;
    const cy = h * (0.16 + (i % 3) * 0.11) + camAlt * 0.08;
    drawCartoonCloud(ctx, cx, cy, (0.72 + (i % 3) * 0.22) * (0.75 + 0.25 * zoom));
  }

  // 2. Cyberpunk Skyline Silhouette (faster parallax!)
  const horizonY = clamp(worldToY(0) - 6, h * 0.42, h + 220);
  drawCyberSkyline(ctx, w, horizonY, camX * 0.28 * Math.sqrt(zoom));

  // 3. Coastal Ocean
  if (horizonY < h) {
    const seaGrad = ctx.createLinearGradient(0, horizonY, 0, h);
    seaGrad.addColorStop(0, '#1f3758');
    seaGrad.addColorStop(0.35, '#132842');
    seaGrad.addColorStop(1, '#081526');
    ctx.fillStyle = seaGrad;
    ctx.fillRect(0, horizonY, w, h - horizonY);

    ctx.strokeStyle = 'rgba(244, 152, 118, 0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 11; i++) {
      const sy = horizonY + 12 + i * 16;
      const sx = (((i * 150 - camX * 0.44) % (w + 220)) + (w + 220)) % (w + 220) - 110;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + 95 + (i % 3) * 45, sy);
      ctx.stroke();
    }
  }

  // 4. Punchy High-Speed Rush Lines!
  if (sim.speed > 24) {
    const intensity = clamp((sim.speed - 24) / 70, 0, 1);
    ctx.save();
    ctx.strokeStyle = `rgba(180, 244, 255, ${0.12 + intensity * 0.28})`;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 16; i++) {
      const lx =
        (((i * 193 - sim.time * (480 + sim.speed * 8.5)) % (w + 260)) + (w + 260)) % (w + 260) - 130;
      const ly = (i * 89 + 37) % Math.max(100, h * 0.78);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx - (45 + intensity * 105), ly);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Visible Neon Wind Shear Ribbons
  for (const wb of sim.windBands) {
    const x1 = worldToX(wb.xStart);
    const x2 = worldToX(wb.xEnd);
    const yTop = worldToY(wb.altMax);
    const yBot = worldToY(wb.altMin);
    if (x2 < -40 || x1 > w + 40) continue;

    ctx.save();
    ctx.fillStyle = 'rgba(255, 77, 121, 0.06)';
    ctx.fillRect(x1, yTop, x2 - x1, yBot - yTop);
    ctx.strokeStyle = 'rgba(255, 110, 148, 0.48)';
    ctx.lineWidth = 1.8;
    for (let r = 0; r < 5; r++) {
      const ry = yTop + ((r + 0.5) / 5) * (yBot - yTop);
      ctx.beginPath();
      for (let sx = x1; sx <= x2; sx += 18) {
        const wave = Math.sin(sx * 0.04 + sim.time * 9 + r * 1.4) * 7;
        if (sx === x1) ctx.moveTo(sx, ry + wave);
        else ctx.lineTo(sx, ry + wave);
      }
      ctx.stroke();
    }
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = 'rgba(255, 130, 165, 0.85)';
    ctx.fillText('≈ WIND GUST ≈', Math.max(x1 + 8, 14), yTop - 6);
    ctx.restore();
  }

  // 6. Subtle Dotted Sky Flight Guide connecting upcoming uncollected rings
  const activeRings = sim.rings.filter((r) => !r.collected && !r.missed);
  if (activeRings.length > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(38, 232, 255, 0.26)';
    ctx.setLineDash([7, 9]);
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < activeRings.length; i++) {
      const rx = worldToX(activeRings[i].x);
      const ry = worldToY(activeRings[i].alt);
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.lineTo(worldToX(sim.destRunwayStartX + 160), worldToY(4));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  // 7. Glowing Neon Sky Coin Rings
  for (const ring of sim.rings) {
    if (ring.collected) continue;
    const rx = worldToX(ring.x);
    const ry = worldToY(ring.alt);
    if (rx < -90 || rx > w + 90) continue;

    const rPx = ring.radiusM * altScale;
    const pulse = 0.88 + 0.12 * Math.sin(sim.time * 7 + ring.id);
    const color =
      ring.kind === 'gold' ? '#ffc845' : ring.kind === 'approach' ? '#9dff47' : '#26e8ff';

    ctx.save();
    ctx.globalAlpha = ring.missed ? 0.28 : 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = ring.kind === 'gold' ? 4.5 : 3.6;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.ellipse(rx, ry, rPx * 0.34, rPx * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(rx, ry, rPx * 0.26, rPx * 0.85 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.font = `700 ${Math.round(11 * clamp(zoom, 0.75, 1.3))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ring.kind === 'gold' ? '★$' : '$', rx, ry);
    ctx.restore();
  }

  // 8. Departure & Destination Skyport Decks
  const deckY = worldToY(0);
  drawRunwayDeck(
    ctx,
    worldToX(-80),
    worldToX(sim.departureRunwayEndX),
    deckY,
    mission.origin.toUpperCase(),
    true,
    false,
    sim.time
  );
  drawRunwayDeck(
    ctx,
    worldToX(sim.destRunwayStartX),
    worldToX(sim.destRunwayEndX),
    deckY,
    mission.destination.toUpperCase(),
    false,
    true,
    sim.time
  );

  // 9. Player Aircraft (Zooms smoothly while controls stay fixed!)
  const planeX = worldToX(sim.x);
  const basePlaneScale = isPortrait
    ? clamp(w / 460, 0.74, 0.96)
    : isShortLandscape
      ? clamp(h / 400, 0.68, 0.92)
      : clamp(Math.min(w, h) / 680, 0.84, 1.25);
  const planeScale = basePlaneScale * zoom;
  const planeY = worldToY(sim.alt) - 18 * planeScale;

  if (sim.alt < 90) {
    const shScale = clamp(1 - sim.alt / 90, 0.2, 1);
    ctx.save();
    ctx.fillStyle = `rgba(4, 10, 18, ${0.42 * shScale})`;
    ctx.beginPath();
    ctx.ellipse(planeX, deckY + 2, 54 * planeScale * shScale, 7 * shScale * zoom, 0, 0, Math.PI * 2);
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
    showVectors: save.adminOverrides.showPhysicsVectors || showProHud,
    alphaRad: sim.alpha,
    time: sim.time,
  });

  // Visual glowing Airbrake spoiler flash on aircraft when holding AIRBRAKE!
  if (sim.brakeActive) {
    ctx.save();
    ctx.translate(planeX, planeY);
    ctx.rotate(-sim.pitch);
    ctx.strokeStyle = '#ff4d79';
    ctx.lineWidth = 3.5 * zoom;
    ctx.beginPath();
    ctx.moveTo(-4 * planeScale, -10 * planeScale);
    ctx.lineTo(-16 * planeScale, -22 * planeScale);
    ctx.stroke();
    ctx.restore();
  }

  // 10. Particles
  for (const p of sim.particles) {
    const px = worldToX(p.x);
    const py = worldToY(p.alt);
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(px, py, (p.size * alpha + 1) * Math.sqrt(zoom), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 11. Floating Popups
  for (const pop of sim.popups) {
    const px = worldToX(pop.x);
    const py = worldToY(pop.alt);
    const alpha = clamp(pop.life / pop.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = pop.big
      ? '700 18px "Chakra Petch", sans-serif'
      : '700 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#060d17';
    ctx.strokeText(pop.text, px, py);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, px, py);
    ctx.restore();
  }

  ctx.restore();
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
  isDestination: boolean,
  time: number
): void {
  if (x2 < -120 || x1 > ctx.canvas.width + 200) return;
  const len = x2 - x1;

  ctx.save();
  ctx.fillStyle = '#1b2b42';
  ctx.strokeStyle = '#060c16';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.rect(x1, y, len, 22);
  ctx.fill();
  ctx.stroke();

  if (isDestination) {
    const perfW = len * 0.34;
    const goodW = len * 0.34;
    ctx.fillStyle = 'rgba(157, 255, 71, 0.36)';
    ctx.fillRect(x1 + 2, y + 1, perfW, 12);
    ctx.fillStyle = 'rgba(38, 232, 255, 0.24)';
    ctx.fillRect(x1 + 2 + perfW, y + 1, goodW, 12);

    ctx.font = '700 10px "Chakra Petch", sans-serif';
    ctx.fillStyle = '#9dff47';
    ctx.fillText('★ PERFECT ×2.5 ★', x1 + 16, y + 36);
    ctx.fillStyle = '#26e8ff';
    ctx.fillText('GOOD ×1.5', x1 + perfW + 16, y + 36);
  }

  ctx.fillStyle = '#0f1c2e';
  for (let px = x1 + 40; px < x2 - 20; px += 120) {
    ctx.fillRect(px, y + 22, 18, 240);
    ctx.strokeRect(px, y + 22, 18, 240);
  }

  ctx.strokeStyle = '#d9eeff';
  ctx.lineWidth = 2.8;
  ctx.setLineDash([20, 16]);
  ctx.beginPath();
  ctx.moveTo(x1 + 24, y + 9);
  ctx.lineTo(x2 - 24, y + 9);
  ctx.stroke();
  ctx.setLineDash([]);

  const pulse = 0.65 + 0.35 * Math.sin(time * 7);
  for (let lx = x1 + 14; lx <= x2 - 14; lx += 54) {
    const isPerfZone = isDestination && lx <= x1 + len * 0.34;
    ctx.fillStyle = isPerfZone
      ? `rgba(157, 255, 71, ${pulse})`
      : 'rgba(38, 232, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(lx, y + 2, isPerfZone ? 4.2 : 2.6, 0, Math.PI * 2);
    ctx.fill();
  }

  const towerX = hasTower ? x1 + 150 : x2 - 140;
  ctx.fillStyle = '#1e324d';
  ctx.strokeStyle = '#060c16';
  ctx.lineWidth = 2.2;
  ctx.fillRect(towerX - 14, y - 68, 28, 68);
  ctx.strokeRect(towerX - 14, y - 68, 28, 68);
  ctx.fillStyle = '#2d4769';
  ctx.beginPath();
  ctx.roundRect(towerX - 26, y - 92, 52, 24, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#26e8ff';
  ctx.fillRect(towerX - 20, y - 86, 40, 9);
  ctx.strokeStyle = '#9bb5cf';
  ctx.beginPath();
  ctx.moveTo(towerX, y - 92);
  ctx.lineTo(towerX, y - 112);
  ctx.stroke();
  ctx.fillStyle = '#ff4d79';
  ctx.beginPath();
  ctx.arc(towerX, y - 114, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '700 12px "Chakra Petch", sans-serif';
  ctx.fillStyle = isDestination ? '#9dff47' : '#26e8ff';
  ctx.fillText(label, x1 + 20, y - 12);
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
  ctx.fillStyle = 'rgba(7, 17, 30, 0.78)';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(38, 232, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();

  const hist = sim.history;
  if (hist.length < 2) return;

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
}
