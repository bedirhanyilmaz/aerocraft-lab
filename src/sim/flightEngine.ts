import {
  AdminOverrides,
  AeroMetrics,
  AircraftClassId,
  DesignParams,
  FlightResult,
  GameSaveState,
  MissionRingDef,
  MissionSpec,
  MissionWindDef,
} from '../types/game';
import { AIRCRAFT_CLASSES, AVIATION_CONTRACTS } from './aircraftCatalog';
import { clamp, computeAeroMetrics } from './flightDynamics';
import { soundEngine } from '../audio/soundEngine';

const G = 9.81;
const RHO = 1.225;
export const DEPARTURE_RUNWAY_END_X = 740;
// Arcade-sim flight tempo boost so flight speed feels thrilling & fast while preserving exact 2nd-order dynamics!
const FLIGHT_TEMPO_MULT = 1.62;

export type FlightPhase = 'TAKEOFF' | 'CLIMB' | 'CRUISE' | 'APPROACH' | 'ROLLOUT' | 'COMPLETE' | 'CRASHED';

export interface FlightTelemetrySample {
  t: number;
  alphaDeg: number;
  pitchDeg: number;
  speedKt: number;
  altM: number;
  pitchCmd: number;
}

export interface SkyRing {
  id: number;
  x: number;
  alt: number;
  radiusM: number;
  kind: 'cyan' | 'gold' | 'approach';
  baseCoins: number;
  collected: boolean;
  missed: boolean;
}

export interface WindBand {
  xStart: number;
  xEnd: number;
  altMin: number;
  altMax: number;
  strength: number;
}

export interface SkyParticle {
  x: number;
  alt: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface FloatingPopup {
  x: number;
  alt: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  big?: boolean;
}

export interface FlightSimState {
  // Position & kinematics
  x: number;
  alt: number;
  vx: number;
  vy: number;
  speed: number;
  gamma: number;
  pitch: number;
  alpha: number;
  alphaDot: number;
  pitchRate: number;

  // 2nd-order propulsion state
  thrustNorm: number;
  thrustNormDot: number;

  // Player controls
  throttleCmd: number;
  pitchCmd: number;
  brakeActive: boolean;

  // Ground & fuel
  onGround: boolean;
  gearCompression: number;
  fuelKg: number;
  fuelMaxKg: number;
  stallWarning: boolean;
  overspeedWarning: boolean;
  gustForce: number;
  inWindBand: boolean;

  // Forces (for Admin Panel telemetry)
  liftN: number;
  dragN: number;
  thrustN: number;
  weightN: number;
  loadFactorG: number;

  // Mission tracking
  time: number;
  phase: FlightPhase;
  reachedCruiseCorridor: boolean;
  cruiseTimeInCorridor: number;
  departureRunwayEndX: number;
  destRunwayStartX: number;
  destRunwayEndX: number;
  touchdownRecorded: boolean;
  touchdownSinkMs: number;
  touchdownSpeedKt: number;
  touchdownPitchDeg: number;
  landingZone: 'PERFECT' | 'GOOD' | 'SAFE' | 'NONE';
  hardLandingFlag: boolean;
  comfortAccum: number;
  comfortSamples: number;
  propAngle: number;

  goAroundCount: number;
  goAroundAvailable: boolean;

  rings: SkyRing[];
  windBands: WindBand[];
  particles: SkyParticle[];
  popups: FloatingPopup[];
  combo: number;
  maxCombo: number;
  ringsCollected: number;
  ringCoins: number;
  screenShake: number;
  boostFlash: number;

  history: FlightTelemetrySample[];
  result: FlightResult | null;
}

/**
 * Generates default course rings & wind bands relative to departureRunwayEndX.
 * Used both by flightEngine (when a mission has no custom rings) and by the Level Editor!
 */
export function buildDefaultMissionCourse(mission: MissionSpec): {
  rings: MissionRingDef[];
  windBands: MissionWindDef[];
} {
  const rings: MissionRingDef[] = [];
  const windBands: MissionWindDef[] = [];
  const midAlt = (mission.targetAltMin + mission.targetAltMax) * 0.5;
  const span = mission.distanceM;
  let id = 1;

  const approachLen = Math.min(span * 0.44, Math.max(1100, span * 0.38));
  const cruiseSpan = Math.max(450, span - approachLen);

  // Climb rings
  rings.push({
    id: id++,
    xOffsetM: Math.round(cruiseSpan * 0.14),
    alt: Math.round(midAlt * 0.46),
    radiusM: 42,
    kind: 'cyan',
    baseCoins: 45,
  });
  rings.push({
    id: id++,
    xOffsetM: Math.round(cruiseSpan * 0.30),
    alt: Math.round(midAlt * 0.84),
    radiusM: 40,
    kind: 'cyan',
    baseCoins: 50,
  });

  // Cruise wave rings
  const cruiseCount = Math.max(3, Math.min(6, Math.round(cruiseSpan / 380)));
  for (let i = 0; i < cruiseCount; i++) {
    const frac = 0.46 + (i / Math.max(1, cruiseCount - 1)) * 0.50;
    const isGold = i % 2 === 1;
    const altOffset = isGold ? (i % 4 === 1 ? 52 : -38) : Math.sin(i * 1.4) * 20;
    rings.push({
      id: id++,
      xOffsetM: Math.round(cruiseSpan * frac),
      alt: Math.round(clamp(midAlt + altOffset, mission.targetAltMin - 15, mission.targetAltMax + 35)),
      radiusM: isGold ? 36 : 42,
      kind: isGold ? 'gold' : 'cyan',
      baseCoins: isGold ? 95 : 55,
    });
  }

  // 3-step Approach Glide-Slope rings
  rings.push({
    id: id++,
    xOffsetM: Math.round(span - approachLen * 0.72),
    alt: Math.round(Math.max(135, midAlt * 0.68)),
    radiusM: 44,
    kind: 'approach',
    baseCoins: 55,
  });
  rings.push({
    id: id++,
    xOffsetM: Math.round(span - approachLen * 0.42),
    alt: Math.round(Math.max(85, midAlt * 0.40)),
    radiusM: 42,
    kind: 'approach',
    baseCoins: 65,
  });
  rings.push({
    id: id++,
    xOffsetM: Math.round(span - approachLen * 0.16),
    alt: 46,
    radiusM: 40,
    kind: 'approach',
    baseCoins: 80,
  });

  if (mission.windStrength >= 0.25) {
    windBands.push({
      xStartOffsetM: Math.round(cruiseSpan * 0.56),
      xEndOffsetM: Math.round(cruiseSpan * 0.84),
      altMin: Math.round(midAlt - 75),
      altMax: Math.round(midAlt + 85),
      strength: mission.windStrength,
    });
  }
  if (mission.windStrength >= 0.45) {
    windBands.push({
      xStartOffsetM: Math.round(span - approachLen * 0.76),
      xEndOffsetM: Math.round(span - approachLen * 0.44),
      altMin: 40,
      altMax: Math.round(midAlt * 0.85),
      strength: Number((mission.windStrength * 1.1).toFixed(2)),
    });
  }

  return { rings, windBands };
}

export function createFlightSimState(
  classId: AircraftClassId,
  mission: MissionSpec
): FlightSimState {
  const spec = AIRCRAFT_CLASSES[classId];
  const departureRunwayEndX = DEPARTURE_RUNWAY_END_X;
  const destRunwayStartX = departureRunwayEndX + mission.distanceM;
  const destRunwayEndX = destRunwayStartX + mission.runwayLengthM;

  const fallback = buildDefaultMissionCourse(mission);
  const ringDefs = mission.customRings && mission.customRings.length > 0 ? mission.customRings : fallback.rings;
  const windDefs =
    mission.customWindBands !== undefined ? mission.customWindBands : fallback.windBands;

  const rings: SkyRing[] = ringDefs.map((r) => ({
    id: r.id,
    x: departureRunwayEndX + r.xOffsetM,
    alt: r.alt,
    radiusM: r.radiusM,
    kind: r.kind,
    baseCoins: r.baseCoins,
    collected: false,
    missed: false,
  }));

  const windBands: WindBand[] = windDefs.map((wb) => ({
    xStart: departureRunwayEndX + wb.xStartOffsetM,
    xEnd: departureRunwayEndX + wb.xEndOffsetM,
    altMin: wb.altMin,
    altMax: wb.altMax,
    strength: wb.strength,
  }));

  return {
    x: 100,
    alt: 0,
    vx: 0,
    vy: 0,
    speed: 0,
    gamma: 0,
    pitch: 0,
    alpha: 0,
    alphaDot: 0,
    pitchRate: 0,
    thrustNorm: 0,
    thrustNormDot: 0,
    throttleCmd: 0,
    pitchCmd: 0,
    brakeActive: false,
    onGround: true,
    gearCompression: 0.15,
    fuelKg: spec.fuelCapacity,
    fuelMaxKg: spec.fuelCapacity,
    stallWarning: false,
    overspeedWarning: false,
    gustForce: 0,
    inWindBand: false,
    liftN: 0,
    dragN: 0,
    thrustN: 0,
    weightN: spec.baseFuselageMass * G,
    loadFactorG: 1.0,
    time: 0,
    phase: 'TAKEOFF',
    reachedCruiseCorridor: false,
    cruiseTimeInCorridor: 0,
    departureRunwayEndX,
    destRunwayStartX,
    destRunwayEndX,
    touchdownRecorded: false,
    touchdownSinkMs: 0,
    touchdownSpeedKt: 0,
    touchdownPitchDeg: 0,
    landingZone: 'NONE',
    hardLandingFlag: false,
    comfortAccum: 100,
    comfortSamples: 1,
    propAngle: 0,
    goAroundCount: 0,
    goAroundAvailable: false,
    rings,
    windBands,
    particles: [],
    popups: [],
    combo: 0,
    maxCombo: 0,
    ringsCollected: 0,
    ringCoins: 0,
    screenShake: 0,
    boostFlash: 0,
    history: [],
    result: null,
  };
}

/**
 * Loops an airborne aircraft cleanly back onto final approach (~1180m before the destination runway)
 * at a calm, controllable approach speed so overshooting is never a dead end!
 */
export function executeGoAround(
  sim: FlightSimState,
  metrics: AeroMetrics
): void {
  if (sim.onGround || sim.phase === 'COMPLETE' || sim.phase === 'CRASHED') return;
  sim.goAroundCount += 1;
  sim.goAroundAvailable = false;
  sim.x = sim.destRunwayStartX - 1180;
  sim.alt = 175;
  const calmApproachSpeed = clamp(metrics.stallSpeedMs * 1.32, 36, 78);
  sim.speed = calmApproachSpeed;
  sim.gamma = -0.04;
  sim.alpha = 0.04;
  sim.alphaDot = 0;
  sim.pitch = 0;
  sim.pitchRate = 0;
  sim.vx = calmApproachSpeed;
  sim.vy = calmApproachSpeed * Math.sin(sim.gamma);
  sim.throttleCmd = 0.25;
  sim.thrustNorm = 0.25;
  sim.thrustNormDot = 0;
  sim.brakeActive = false;
  sim.phase = 'APPROACH';
  sim.boostFlash = 0.9;

  // Re-arm any missed approach rings so the player gets visual glide-slope guidance again
  for (const r of sim.rings) {
    if (r.kind === 'approach' && !r.collected) {
      r.missed = false;
    }
  }

  spawnParticles(sim, sim.x, sim.alt, 18, '#26e8ff', 48);
  spawnPopup(sim, sim.x + 40, sim.alt + 24, '↻ GO-AROUND: FINAL APPROACH ALIGNED!', '#26e8ff', true);
  soundEngine.playUpgrade();
}

function spawnParticles(
  sim: FlightSimState,
  x: number,
  alt: number,
  count: number,
  color: string,
  spreadSpeed: number
): void {
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const spd = spreadSpeed * (0.45 + Math.random() * 0.85);
    sim.particles.push({
      x,
      alt,
      vx: Math.cos(ang) * spd + sim.vx * 0.35,
      vy: Math.sin(ang) * spd,
      life: 0.55 + Math.random() * 0.35,
      maxLife: 0.9,
      size: 2.5 + Math.random() * 3.5,
      color,
    });
  }
}

function spawnPopup(
  sim: FlightSimState,
  x: number,
  alt: number,
  text: string,
  color: string,
  big = false
): void {
  sim.popups.push({
    x,
    alt,
    text,
    color,
    life: big ? 1.65 : 1.05,
    maxLife: big ? 1.65 : 1.05,
    big,
  });
}

export function computeContractBonuses(save: GameSaveState): {
  flightMult: number;
  fleetMult: number;
  fuelSave: number;
  comfortMult: number;
  speedMult: number;
} {
  let flightMult = 1;
  let fleetMult = 1;
  let fuelSave = 0;
  let comfortMult = 1;
  let speedMult = 1;

  for (const id of save.signedContracts) {
    const c = AVIATION_CONTRACTS.find((item) => item.id === id);
    if (!c) continue;
    if (c.bonusType === 'flight_mult') flightMult += c.bonusValue;
    if (c.bonusType === 'fleet_mult') fleetMult += c.bonusValue;
    if (c.bonusType === 'fuel_save') fuelSave += c.bonusValue;
    if (c.bonusType === 'comfort_mult') comfortMult += c.bonusValue;
    if (c.bonusType === 'speed_mult') {
      speedMult += c.bonusValue;
      fleetMult += c.bonusValue * 0.65;
    }
  }
  return { flightMult, fleetMult, fuelSave: Math.min(0.6, fuelSave), comfortMult, speedMult };
}

export function computeFleetMissionIncome(save: GameSaveState): number {
  const bonuses = computeContractBonuses(save);
  const raw = save.fleet.reduce((acc, unit) => acc + unit.coinsPerMission, 0);
  return Math.round(raw * bonuses.fleetMult);
}

function finalizeFlightResult(
  sim: FlightSimState,
  mission: MissionSpec,
  metrics: AeroMetrics,
  save: GameSaveState,
  crashed: boolean,
  reason: string
): FlightResult {
  soundEngine.stopEngine();
  const bonuses = computeContractBonuses(save);
  const avgComfort = clamp(Math.round(sim.comfortAccum / Math.max(1, sim.comfortSamples)), 10, 100);
  const fuelRemainingPct = clamp(Math.round((sim.fuelKg / Math.max(1, sim.fuelMaxKg)) * 100), 0, 100);
  const fleetIncome = computeFleetMissionIncome(save);

  const isLevel1Tutorial = mission.id === 1 && !save.hangarUnlocked;
  const reachedHalfway =
    sim.x > sim.departureRunwayEndX + mission.distanceM * 0.35 || sim.ringsCollected >= 2;

  if (crashed) {
    soundEngine.playTouchdown('crash');
    if (isLevel1Tutorial && reachedHalfway) {
      const testCoins = 650;
      return {
        missionId: mission.id,
        success: false,
        tutorialComplete: true,
        crashed: true,
        hardLanding: true,
        touchdownSinkMs: sim.touchdownSinkMs,
        touchdownSpeedKt: sim.touchdownSpeedKt,
        touchdownPitchDeg: sim.touchdownPitchDeg,
        landingZone: 'NONE',
        ringsCollected: sim.ringsCollected,
        ringsTotal: sim.rings.length,
        maxCombo: sim.maxCombo,
        ringCoins: sim.ringCoins,
        avgComfort,
        fuelRemainingPct,
        flightTimeSec: sim.time,
        baseCoins: testCoins,
        smoothLandingBonus: 0,
        efficiencyBonus: 0,
        comfortBonus: 0,
        contractBonus: 0,
        fleetIncome,
        totalCoins: testCoins + sim.ringCoins + fleetIncome,
        grade: 'TEST',
        stars: 1,
        feedback: `${reason} Your factory plane bounced hard (ζ=${metrics.shortPeriod.zeta.toFixed(2)}). DESIGN LAB IS NOW UNLOCKED — shift CG forward & grow the tail, then retry!`,
      };
    }

    return {
      missionId: mission.id,
      success: false,
      tutorialComplete: false,
      crashed: true,
      hardLanding: true,
      touchdownSinkMs: sim.touchdownSinkMs,
      touchdownSpeedKt: sim.touchdownSpeedKt,
      touchdownPitchDeg: sim.touchdownPitchDeg,
      landingZone: 'NONE',
      ringsCollected: sim.ringsCollected,
      ringsTotal: sim.rings.length,
      maxCombo: sim.maxCombo,
      ringCoins: sim.ringCoins,
      avgComfort,
      fuelRemainingPct,
      flightTimeSec: sim.time,
      baseCoins: 100,
      smoothLandingBonus: 0,
      efficiencyBonus: 0,
      comfortBonus: 0,
      contractBonus: 0,
      fleetIncome: Math.round(fleetIncome * 0.25),
      totalCoins: 100 + sim.ringCoins + Math.round(fleetIncome * 0.25),
      grade: 'C',
      stars: 0,
      feedback: `${reason} Tip: Hold BRAKE/AIRBRAKE on approach to slow down smoothly, or tune CG & Tail in the Design Lab!`,
    };
  }

  const classMult =
    save.activeClassId === 'cx04'
      ? 1.0
      : save.activeClassId === 'vt12'
        ? 1.55
        : save.activeClassId === 'nx70'
          ? 2.35
          : 3.6;

  const zoneMult =
    sim.landingZone === 'PERFECT' ? 2.5 : sim.landingZone === 'GOOD' ? 1.5 : 1.0;

  const baseCoins = Math.round(mission.baseReward * classMult);
  const sinkRatio = clamp(1 - sim.touchdownSinkMs / Math.max(1, mission.maxLandingSinkMs), 0, 1);
  const smoothLandingBonus = sim.hardLandingFlag
    ? 0
    : Math.round(baseCoins * (0.22 + 0.36 * sinkRatio) * zoneMult * 0.55 * bonuses.comfortMult);
  const efficiencyBonus = Math.round(
    baseCoins * ((metrics.efficiencyScore / 100) * 0.32 + (fuelRemainingPct / 100) * 0.14) * (1 + bonuses.fuelSave)
  );
  const comfortBonus = Math.round(
    baseCoins * ((avgComfort / 100) * 0.24) * bonuses.comfortMult
  );
  const preContract = baseCoins + sim.ringCoins + smoothLandingBonus + efficiencyBonus + comfortBonus;
  const contractBonus = Math.round(preContract * (bonuses.flightMult - 1 + (bonuses.speedMult - 1) * 0.5));
  const totalCoins = preContract + contractBonus + fleetIncome;

  let grade: FlightResult['grade'] = 'B';
  let stars: 0 | 1 | 2 | 3 = 2;
  if (sim.hardLandingFlag) {
    grade = isLevel1Tutorial ? 'TEST' : 'C';
    stars = 1;
  } else if (sim.landingZone === 'PERFECT' && sim.touchdownSinkMs < 2.2) {
    grade = 'S';
    stars = 3;
  } else if (sim.touchdownSinkMs < 2.6 || sim.ringsCollected >= Math.ceil(sim.rings.length * 0.6)) {
    grade = 'A';
    stars = sim.ringsCollected >= Math.ceil(sim.rings.length * 0.5) ? 3 : 2;
  }

  const feedback = sim.hardLandingFlag
    ? isLevel1Tutorial
      ? `Rough bounce (${sim.touchdownSinkMs.toFixed(1)} m/s)! Factory damping is bouncy (ζ=${metrics.shortPeriod.zeta.toFixed(2)}). DESIGN LAB IS UNLOCKED — tune CG & tail and nail that green PERFECT deck!`
      : `Hard touchdown (${sim.touchdownSinkMs.toFixed(1)} m/s). Hold AIRBRAKE on descent to arrive slower & flare gently.`
    : sim.landingZone === 'PERFECT'
      ? `BUTTER LANDING ON THE PERFECT ×2.5 DECK (${sim.touchdownSinkMs.toFixed(1)} m/s)! ${sim.ringsCollected}/${sim.rings.length} rings grabbed (Max ×${Math.max(1, sim.maxCombo)} combo)!`
      : `Clean arrival at ${mission.destination} (${sim.touchdownSinkMs.toFixed(1)} m/s) — ${sim.ringsCollected}/${sim.rings.length} rings collected!`;

  return {
    missionId: mission.id,
    success: true,
    tutorialComplete: mission.id === 1,
    crashed: false,
    hardLanding: sim.hardLandingFlag,
    touchdownSinkMs: sim.touchdownSinkMs,
    touchdownSpeedKt: sim.touchdownSpeedKt,
    touchdownPitchDeg: sim.touchdownPitchDeg,
    landingZone: sim.landingZone,
    ringsCollected: sim.ringsCollected,
    ringsTotal: sim.rings.length,
    maxCombo: sim.maxCombo,
    ringCoins: sim.ringCoins,
    avgComfort,
    fuelRemainingPct,
    flightTimeSec: sim.time,
    baseCoins,
    smoothLandingBonus,
    efficiencyBonus,
    comfortBonus,
    contractBonus,
    fleetIncome,
    totalCoins,
    grade,
    stars,
    feedback,
  };
}

/**
 * Advances the flight simulation using fixed substeps integrating the aircraft's
 * 2nd-order Short-Period Pitch and Propulsion Transfer Functions, Airbrake/Wheel Brakes,
 * Sky Coin Rings, and automatic Go-Around loop!
 */
export function stepFlightSim(
  sim: FlightSimState,
  dtRaw: number,
  classId: AircraftClassId,
  params: DesignParams,
  mission: MissionSpec,
  save: GameSaveState,
  overrides: AdminOverrides,
  externalGustPulse = 0
): AeroMetrics {
  const metrics = computeAeroMetrics(classId, params, overrides);
  const spec = AIRCRAFT_CLASSES[classId];

  const dtTotal = clamp(dtRaw, 0.001, 0.05);
  sim.screenShake = Math.max(0, sim.screenShake - dtTotal * 26);
  sim.boostFlash = Math.max(0, sim.boostFlash - dtTotal * 2.5);

  for (let i = sim.particles.length - 1; i >= 0; i--) {
    const p = sim.particles[i];
    p.x += p.vx * dtTotal;
    p.alt += p.vy * dtTotal;
    p.vy -= 14 * dtTotal;
    p.life -= dtTotal;
    if (p.life <= 0) sim.particles.splice(i, 1);
  }
  for (let i = sim.popups.length - 1; i >= 0; i--) {
    const pop = sim.popups[i];
    pop.alt += 36 * dtTotal;
    pop.life -= dtTotal;
    if (pop.life <= 0) sim.popups.splice(i, 1);
  }

  if (sim.phase === 'COMPLETE' || sim.phase === 'CRASHED') {
    soundEngine.stopEngine();
    return metrics;
  }

  const substeps = 4;
  const dt = dtTotal / substeps;
  const bonuses = computeContractBonuses(save);

  const sp = metrics.shortPeriod;
  const propTf = metrics.propulsion;
  const S = params.wingArea;
  const kInduced = 1 / (Math.PI * metrics.oswaldE * metrics.aspectRatio);
  const weightN = metrics.totalMass * G;
  sim.weightN = weightN;

  for (let step = 0; step < substeps; step++) {
    sim.time += dt;

    // 1. 2nd-Order Propulsion Spool Transfer Function
    const effectiveThrottle = sim.fuelKg > 0 && !sim.brakeActive ? sim.throttleCmd : 0;
    const thrustAccel =
      propTf.wn * propTf.wn * (effectiveThrottle - sim.thrustNorm) -
      2 * propTf.zeta * propTf.wn * sim.thrustNormDot;
    sim.thrustNormDot += thrustAccel * dt;
    sim.thrustNorm = clamp(sim.thrustNorm + sim.thrustNormDot * dt, 0, 1.08);

    const thrustN = sim.thrustNorm * metrics.maxThrustN;
    sim.thrustN = thrustN;

    const burnRateKgPerSec =
      (metrics.fuelBurnKgPerMin / 60) * (0.12 + 0.88 * sim.thrustNorm) * (1 - bonuses.fuelSave);
    sim.fuelKg = Math.max(0, sim.fuelKg - burnRateKgPerSec * dt);

    sim.propAngle += dt * (8 + 42 * sim.thrustNorm);

    // Check visible neon wind bands
    let bandMult = 1.0;
    sim.inWindBand = false;
    for (const wb of sim.windBands) {
      if (sim.x >= wb.xStart && sim.x <= wb.xEnd && sim.alt >= wb.altMin && sim.alt <= wb.altMax) {
        bandMult = 2.0;
        sim.inWindBand = true;
        break;
      }
    }

    const gustScale = mission.windStrength * overrides.windGustScale * bandMult;
    const gustWave =
      Math.sin(sim.time * 1.65) * 0.48 +
      Math.sin(sim.time * 3.4 + 1.2) * 0.34 +
      Math.cos(sim.time * 5.6) * 0.18;
    const altitudeFactor = sim.onGround ? 0 : clamp(sim.alt / 95, 0.25, 1.0);
    const gustTorque = (gustWave * 0.09 * gustScale + externalGustPulse * 0.35) * altitudeFactor;
    sim.gustForce = gustTorque;

    const vEff = Math.max(1, sim.speed);
    const qDyn = 0.5 * RHO * sim.speed * sim.speed;
    const speedAuthority = clamp(sim.speed / Math.max(16, metrics.stallSpeedMs * 0.82), 0.10, 1.35);

    if (sim.onGround) {
      const overDepartureRunway = sim.x <= sim.departureRunwayEndX;
      const overDestRunway = sim.x >= sim.destRunwayStartX && sim.x <= sim.destRunwayEndX;

      const clGround = clamp(metrics.cl0 + metrics.clAlpha * sim.alpha, -0.2, metrics.clMax);
      // Ground spoilers deploy automatically after touchdown or when holding BRAKE
      const spoilerCd = sim.touchdownRecorded || sim.brakeActive ? 0.16 : 0;
      const cdGround = metrics.cd0 + spoilerCd + kInduced * clGround * clGround;
      const liftN = (sim.touchdownRecorded ? 0.45 : 1.0) * qDyn * S * clGround;
      const dragN = qDyn * S * cdGround;
      sim.liftN = liftN;
      sim.dragN = dragN;

      // Strong, responsive Wheel Brakes + Reverse Thrust!
      const isBraking = sim.brakeActive || (sim.touchdownRecorded && sim.throttleCmd < 0.22);
      const rollingMu = sim.brakeActive ? 1.45 : isBraking ? 0.62 : 0.018;
      const normalForce = Math.max(weightN * (sim.touchdownRecorded ? 0.55 : 0), weightN - liftN);
      const frictionN = normalForce * rollingMu;
      const reverseThrustN =
        sim.touchdownRecorded && (sim.brakeActive || sim.throttleCmd < 0.15)
          ? metrics.maxThrustN * (sim.brakeActive ? 0.48 : 0.22)
          : 0;

      // Tire brake smoke particles when braking fast on runway!
      if (sim.touchdownRecorded && sim.speed > 16 && Math.random() < (sim.brakeActive ? 0.35 : 0.12)) {
        spawnParticles(sim, sim.x - 10, 2, 1, sim.brakeActive ? '#ff8aa8' : '#cfe5ff', 10);
      }

      const takeoffBoost = !sim.touchdownRecorded ? 2.15 : 1.0;
      const accelX =
        (thrustN * takeoffBoost - dragN - (sim.vx > 0.2 ? frictionN + reverseThrustN : 0)) /
        metrics.totalMass;
      sim.vx = Math.max(0, sim.vx + accelX * dt);
      sim.vy = 0;
      sim.speed = sim.vx;
      sim.gamma = 0;
      sim.x += sim.vx * dt * FLIGHT_TEMPO_MULT;
      sim.alt = 0;
      sim.gearCompression = clamp((normalForce / weightN) * 0.65, 0, 1);

      const rotSpeed = metrics.stallSpeedMs * 0.78;
      if (sim.speed >= rotSpeed && sim.pitchCmd > 0.04 && !sim.touchdownRecorded) {
        const targetRotAlpha = clamp(sim.pitchCmd * 0.24 * sp.gain, 0, 0.26);
        const rotAccel =
          sp.wn * sp.wn * (targetRotAlpha - sim.alpha) - 2 * sp.zeta * sp.wn * sim.alphaDot;
        sim.alphaDot += rotAccel * dt;
        sim.alpha = clamp(sim.alpha + sim.alphaDot * dt, 0, 0.26);
        sim.pitch = sim.alpha;
      } else {
        sim.alpha += (0 - sim.alpha) * Math.min(1, 6 * dt);
        sim.alphaDot *= 0.85;
        sim.pitch = sim.alpha;
      }

      // Liftoff!
      if (!sim.touchdownRecorded && liftN > weightN * 0.98 && sim.speed >= metrics.stallSpeedMs * 0.85) {
        sim.onGround = false;
        sim.vy = Math.max(3.2, ((liftN - weightN) / metrics.totalMass) * 0.85 + 2.0);
        sim.gamma = Math.atan2(sim.vy, Math.max(5, sim.vx));
        sim.pitch = sim.gamma + sim.alpha;
        sim.phase = 'CLIMB';
        spawnParticles(sim, sim.x, 2, 10, '#26e8ff', 28);
        spawnPopup(sim, sim.x + 25, 22, 'AIRBORNE!', '#9dff47', true);
      }

      if (!sim.touchdownRecorded && !overDepartureRunway && sim.x > sim.departureRunwayEndX + 25) {
        sim.phase = 'CRASHED';
        sim.screenShake = 14;
        spawnParticles(sim, sim.x, 4, 24, '#ff4d79', 65);
        sim.result = finalizeFlightResult(
          sim,
          mission,
          metrics,
          save,
          true,
          'Ran off the departure runway — pull PITCH UP once speed climbs!'
        );
        return metrics;
      }

      // Successful rollout completion on destination runway!
      if (sim.touchdownRecorded) {
        if (!overDestRunway && sim.x > sim.destRunwayEndX + 25) {
          sim.phase = 'CRASHED';
          sim.screenShake = 14;
          spawnParticles(sim, sim.x, 4, 24, '#ff4d79', 65);
          sim.result = finalizeFlightResult(
            sim,
            mission,
            metrics,
            save,
            true,
            'Overran the skyport deck — hold BRAKE/AIRBRAKE on approach and after touchdown!'
          );
          return metrics;
        }
        if (sim.speed < 11 || (sim.x > sim.destRunwayStartX + mission.runwayLengthM * 0.72 && sim.speed < 24)) {
          sim.phase = 'COMPLETE';
          sim.result = finalizeFlightResult(sim, mission, metrics, save, false, 'Landed');
          return metrics;
        }
      }
    } else {
      // AIRBORNE 2ND-ORDER TRANSFER FUNCTION FLIGHT DYNAMICS
      const clLevel = clamp(weightN / Math.max(100, qDyn * S), 0.08, metrics.clMax * 0.9);
      const alphaTrim = clamp((clLevel - metrics.cl0) / Math.max(1.5, metrics.clAlpha), -0.08, 0.22);

      const wnEff = sp.wn * clamp(0.68 + 0.44 * speedAuthority, 0.55, 1.45);
      const zetaEff = sp.stable ? sp.zeta : -0.14;
      const cmdAoA = sim.pitchCmd * 0.24 * sp.gain * speedAuthority;

      const alphaErr = sim.alpha - alphaTrim;
      const alphaAccel =
        wnEff * wnEff * (cmdAoA - alphaErr) -
        2 * zetaEff * wnEff * sim.alphaDot +
        gustTorque * wnEff * wnEff;

      sim.alphaDot = clamp(sim.alphaDot + alphaAccel * dt, -2.5, 2.5);
      sim.alpha = clamp(sim.alpha + sim.alphaDot * dt, -0.34, 0.42);

      const alphaStall = (metrics.clMax - metrics.cl0) / Math.max(1.5, metrics.clAlpha);
      let cl: number;
      if (sim.alpha <= alphaStall) {
        cl = metrics.cl0 + metrics.clAlpha * sim.alpha;
        sim.stallWarning = sim.alpha > alphaStall * 0.88 || sim.speed < metrics.stallSpeedMs * 1.03;
      } else {
        const excess = sim.alpha - alphaStall;
        cl = Math.max(0.35, metrics.clMax - 2.4 * excess);
        sim.stallWarning = true;
        sim.alphaDot -= 1.6 * excess * dt;
      }

      if (sim.stallWarning) {
        soundEngine.playStallBeep();
      }

      // Realistic Idle Prop/Spoiler Drag + Dedicated AIRBRAKE Drag so descent NEVER turns into runaway overspeed!
      const idlePropDragCd = sim.throttleCmd < 0.18 ? 0.068 * (1 - sim.throttleCmd / 0.18) : 0;
      const airbrakeCd = sim.brakeActive ? 0.175 : 0;
      const highSpeedDiveBrake =
        sim.gamma < -0.02 && sim.speed > metrics.stallSpeedMs * 1.45
          ? 0.055 * clamp((sim.speed - metrics.stallSpeedMs * 1.45) / 30, 0, 1.4)
          : 0;

      const cd =
        metrics.cd0 +
        idlePropDragCd +
        airbrakeCd +
        highSpeedDiveBrake +
        kInduced * cl * cl +
        (sim.stallWarning && sim.alpha > alphaStall ? 0.12 : 0);

      const liftN = qDyn * S * cl;
      const dragN = qDyn * S * cd;
      sim.liftN = liftN;
      sim.dragN = dragN;
      sim.loadFactorG = clamp(liftN / weightN, -1.5, 4.5);

      // Gentle descent gravity coupling (0.50x when diving) + snappy cruise thrust punch!
      const gravitySlopeTerm =
        sim.gamma < 0 ? 0.50 * weightN * Math.sin(sim.gamma) : weightN * Math.sin(sim.gamma);

      const vDot =
        (thrustN * 1.32 * Math.cos(sim.alpha) - dragN - gravitySlopeTerm) / metrics.totalMass;
      const gammaDot =
        (liftN + thrustN * Math.sin(sim.alpha) - weightN * Math.cos(sim.gamma)) /
        Math.max(500, metrics.totalMass * vEff);

      sim.speed = clamp(sim.speed + vDot * dt, 10, metrics.cruiseSpeedMs * 1.55);
      sim.overspeedWarning = sim.speed > metrics.cruiseSpeedMs * 1.38;

      const prevPitch = sim.pitch;
      sim.gamma = clamp(sim.gamma + gammaDot * dt, -0.52, 0.54);
      sim.pitch = clamp(sim.gamma + sim.alpha, -0.64, 0.64);
      sim.pitchRate = (sim.pitch - prevPitch) / dt;

      sim.vx = sim.speed * Math.cos(sim.gamma);
      sim.vy = sim.speed * Math.sin(sim.gamma);
      sim.x += sim.vx * dt * FLIGHT_TEMPO_MULT;
      sim.alt += sim.vy * dt * (FLIGHT_TEMPO_MULT * 0.85);
      sim.gearCompression = Math.max(0, sim.gearCompression - 3 * dt);

      // Subtle airbrake cyan/coral trail particles while holding Airbrake in flight
      if (sim.brakeActive && Math.random() < 0.25) {
        spawnParticles(sim, sim.x - 16, sim.alt, 1, '#ff8aa8', 12);
      }

      // Check Sky Coin Ring collisions!
      for (const ring of sim.rings) {
        if (ring.collected || ring.missed) continue;
        const dx = sim.x - ring.x;
        const dy = sim.alt - ring.alt;
        if (Math.abs(dx) < 40 && Math.abs(dy) <= ring.radiusM + 16) {
          ring.collected = true;
          sim.ringsCollected += 1;
          sim.combo = Math.min(5, sim.combo + 1);
          sim.maxCombo = Math.max(sim.maxCombo, sim.combo);
          const earned = Math.round(ring.baseCoins * (1 + (sim.combo - 1) * 0.35));
          sim.ringCoins += earned;
          sim.boostFlash = 1.0;
          sim.screenShake = Math.max(sim.screenShake, 3.5);
          // Give gentle speed boost on cruise/climb rings, but NOT on approach rings (keep approach calm!)
          if (ring.kind !== 'approach') {
            sim.speed = Math.min(metrics.cruiseSpeedMs * 1.32, sim.speed + 3.5);
          }

          const col =
            ring.kind === 'gold' ? '#ffc845' : ring.kind === 'approach' ? '#9dff47' : '#26e8ff';
          spawnParticles(sim, ring.x, ring.alt, ring.kind === 'gold' ? 22 : 16, col, 55);
          spawnPopup(
            sim,
            ring.x,
            ring.alt + 18,
            sim.combo > 1 ? `+${earned} (×${sim.combo})` : `+${earned}`,
            col,
            ring.kind === 'gold' || sim.combo >= 3
          );
          soundEngine.playRingCollect(sim.combo, ring.kind === 'gold');
        } else if (dx > 56) {
          ring.missed = true;
          if (sim.combo > 0) sim.combo = 0;
        }
      }

      // Comfort tracking
      const pitchJitter = Math.abs(sim.pitchRate) * 24 + Math.abs(sim.loadFactorG - 1) * 28;
      const instComfort = clamp(100 - pitchJitter, 10, 100);
      sim.comfortAccum += instComfort * dt;
      sim.comfortSamples += dt;

      // Mission phase update & GO-AROUND check!
      const distToDest = sim.destRunwayStartX - sim.x;
      if (sim.alt >= mission.targetAltMin && sim.alt <= mission.targetAltMax) {
        sim.reachedCruiseCorridor = true;
        sim.cruiseTimeInCorridor += dt;
      }
      if (distToDest <= 1250) {
        sim.phase = 'APPROACH';
      } else if (sim.reachedCruiseCorridor) {
        sim.phase = 'CRUISE';
      } else {
        sim.phase = 'CLIMB';
      }

      // Go-Around availability when overshooting past mid-runway while still high,
      // and AUTOMATIC Go-Around loop once 360m past the end of the destination runway!
      sim.goAroundAvailable =
        (sim.x > sim.destRunwayStartX + mission.runwayLengthM * 0.45 && sim.alt > 28) ||
        sim.x > sim.destRunwayEndX - 100;

      if (sim.x > sim.destRunwayEndX + 360) {
        executeGoAround(sim, metrics);
        continue;
      }

      // Ground / Skyport Deck contact check!
      if (sim.alt <= 0) {
        sim.alt = 0;
        const sinkRate = Math.abs(Math.min(0, sim.vy));
        const pitchDeg = (sim.pitch * 180) / Math.PI;
        const speedKt = sim.speed * 1.94384;
        const overDestRunway = sim.x >= sim.destRunwayStartX - 40 && sim.x <= sim.destRunwayEndX;
        const overDepartureRunway = sim.x <= sim.departureRunwayEndX + 30;

        sim.touchdownSinkMs = sinkRate;
        sim.touchdownSpeedKt = speedKt;
        sim.touchdownPitchDeg = pitchDeg;

        if (!overDestRunway && !overDepartureRunway) {
          sim.phase = 'CRASHED';
          sim.screenShake = 16;
          spawnParticles(sim, sim.x, 4, 28, '#ff4d79', 70);
          sim.result = finalizeFlightResult(
            sim,
            mission,
            metrics,
            save,
            true,
            sim.x < sim.destRunwayStartX
              ? 'Splashed down short of the destination runway!'
              : 'Descended past the destination deck!'
          );
          return metrics;
        }

        if (overDepartureRunway && sim.time > 3 && !sim.reachedCruiseCorridor) {
          if (sinkRate > 7.0 || pitchDeg < -11) {
            sim.phase = 'CRASHED';
            sim.screenShake = 14;
            spawnParticles(sim, sim.x, 4, 22, '#ff4d79', 60);
            sim.result = finalizeFlightResult(
              sim,
              mission,
              metrics,
              save,
              true,
              'Hard bounce on departure runway!'
            );
            return metrics;
          }
          sim.onGround = true;
          sim.vy = 0;
          sim.gamma = 0;
          continue;
        }

        const extremeCrashSink = mission.maxLandingSinkMs * 2.25;
        if (sinkRate > extremeCrashSink || pitchDeg < -12) {
          sim.phase = 'CRASHED';
          sim.screenShake = 16;
          spawnParticles(sim, sim.x, 4, 28, '#ff4d79', 72);
          sim.result = finalizeFlightResult(
            sim,
            mission,
            metrics,
            save,
            true,
            `Hard impact (${sinkRate.toFixed(1)} m/s sink)!`
          );
          return metrics;
        }

        // Landed on Destination Runway! Determine Precision Zone!
        const distIntoRunway = sim.x - sim.destRunwayStartX;
        const perfectEnd = mission.runwayLengthM * 0.34;
        const goodEnd = mission.runwayLengthM * 0.68;

        sim.landingZone =
          distIntoRunway <= perfectEnd
            ? 'PERFECT'
            : distIntoRunway <= goodEnd
              ? 'GOOD'
              : 'SAFE';

        sim.onGround = true;
        sim.touchdownRecorded = true;
        sim.goAroundAvailable = false;
        sim.hardLandingFlag = sinkRate > mission.maxLandingSinkMs;
        sim.vy = 0;
        sim.gamma = 0;
        sim.gearCompression = clamp(sinkRate / 6, 0.3, 1.0);
        sim.phase = 'ROLLOUT';
        if (sim.throttleCmd > 0.15) sim.throttleCmd = 0;

        if (sim.hardLandingFlag) {
          sim.screenShake = 11;
          spawnParticles(sim, sim.x, 3, 20, '#ff4d79', 48);
          spawnPopup(sim, sim.x, 28, `HARD BOUNCE (${sinkRate.toFixed(1)} m/s)`, '#ff4d79', true);
          soundEngine.playTouchdown('hard');
        } else if (sim.landingZone === 'PERFECT') {
          sim.screenShake = 4;
          spawnParticles(sim, sim.x, 3, 28, '#9dff47', 58);
          spawnPopup(sim, sim.x, 30, 'PERFECT DECK ×2.5!', '#9dff47', true);
          soundEngine.playTouchdown('perfect');
        } else {
          sim.screenShake = 3;
          spawnParticles(sim, sim.x, 3, 16, '#26e8ff', 42);
          spawnPopup(
            sim,
            sim.x,
            26,
            sim.landingZone === 'GOOD' ? 'GOOD LANDING ×1.5!' : 'SAFE TOUCHDOWN!',
            '#26e8ff',
            true
          );
          soundEngine.playTouchdown('good');
        }
      }
    }
  }

  soundEngine.updateEngine(
    sim.thrustNorm,
    sim.speed,
    spec.propulsion === 'turbofan',
    sim.thrustNorm > 0.02 || sim.speed > 2
  );

  const lastSample = sim.history[sim.history.length - 1];
  if (!lastSample || sim.time - lastSample.t >= 0.065) {
    sim.history.push({
      t: sim.time,
      alphaDeg: (sim.alpha * 180) / Math.PI,
      pitchDeg: (sim.pitch * 180) / Math.PI,
      speedKt: sim.speed * 1.94384,
      altM: sim.alt,
      pitchCmd: sim.pitchCmd,
    });
    if (sim.history.length > 120) {
      sim.history.shift();
    }
  }

  return metrics;
}
