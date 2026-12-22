import {
  AdminOverrides,
  AeroMetrics,
  AircraftClassId,
  DesignParams,
  FlightResult,
  GameSaveState,
  MissionSpec,
} from '../types/game';
import { AIRCRAFT_CLASSES, AVIATION_CONTRACTS } from './aircraftCatalog';
import { clamp, computeAeroMetrics } from './flightDynamics';

const G = 9.81;
const RHO = 1.225;

export type FlightPhase = 'TAKEOFF' | 'CLIMB' | 'CRUISE' | 'APPROACH' | 'ROLLOUT' | 'COMPLETE' | 'CRASHED';

export interface FlightTelemetrySample {
  t: number;
  alphaDeg: number;
  pitchDeg: number;
  speedKt: number;
  altM: number;
  pitchCmd: number;
}

export interface FlightSimState {
  // Position & kinematics
  x: number;               // horizontal distance from departure start (m)
  alt: number;             // altitude above runway deck (m)
  vx: number;              // horizontal velocity (m/s)
  vy: number;              // vertical velocity (m/s)
  speed: number;           // airspeed (m/s)
  gamma: number;           // flight path angle (rad)
  pitch: number;           // pitch attitude theta (rad)
  alpha: number;           // angle of attack (rad)
  alphaDot: number;        // d(alpha)/dt (rad/s)
  pitchRate: number;       // q (rad/s)

  // 2nd-order propulsion state
  thrustNorm: number;      // 0..1 actual spooled thrust
  thrustNormDot: number;

  // Player controls
  throttleCmd: number;     // 0..1
  pitchCmd: number;        // -1 (nose down) .. +1 (nose up)

  // Ground & fuel
  onGround: boolean;
  gearCompression: number; // 0..1 visual suspension
  fuelKg: number;
  fuelMaxKg: number;
  stallWarning: boolean;
  overspeedWarning: boolean;
  gustForce: number;       // live gust perturbation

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
  hardLandingFlag: boolean;
  comfortAccum: number;
  comfortSamples: number;
  propAngle: number;

  // Rolling buffer for real-time HUD oscilloscope & Admin Panel
  history: FlightTelemetrySample[];
  result: FlightResult | null;
}

export function createFlightSimState(
  classId: AircraftClassId,
  mission: MissionSpec
): FlightSimState {
  const spec = AIRCRAFT_CLASSES[classId];
  const departureRunwayEndX = 950;
  const destRunwayStartX = departureRunwayEndX + mission.distanceM;
  const destRunwayEndX = destRunwayStartX + mission.runwayLengthM;

  return {
    x: 110,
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
    onGround: true,
    gearCompression: 0.15,
    fuelKg: spec.fuelCapacity,
    fuelMaxKg: spec.fuelCapacity,
    stallWarning: false,
    overspeedWarning: false,
    gustForce: 0,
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
    hardLandingFlag: false,
    comfortAccum: 100,
    comfortSamples: 1,
    propAngle: 0,
    history: [],
    result: null,
  };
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
  const bonuses = computeContractBonuses(save);
  const avgComfort = clamp(Math.round(sim.comfortAccum / Math.max(1, sim.comfortSamples)), 10, 100);
  const fuelRemainingPct = clamp(Math.round((sim.fuelKg / Math.max(1, sim.fuelMaxKg)) * 100), 0, 100);
  const fleetIncome = computeFleetMissionIncome(save);

  const isLevel1Tutorial = mission.id === 1 && !save.hangarUnlocked;
  const reachedApproach = sim.x > sim.destRunwayStartX - 900 || sim.touchdownRecorded;

  if (crashed) {
    // In Level 1, if the player flew at least partway into the mission and crashed due to poor factory damping,
    // still complete the flight test and unlock Design Hangar with telemetry coins!
    if (isLevel1Tutorial && (sim.x > 1200 || reachedApproach)) {
      const testCoins = 620;
      return {
        missionId: mission.id,
        success: false,
        tutorialComplete: true,
        crashed: true,
        hardLanding: true,
        touchdownSinkMs: sim.touchdownSinkMs,
        touchdownSpeedKt: sim.touchdownSpeedKt,
        touchdownPitchDeg: sim.touchdownPitchDeg,
        avgComfort,
        fuelRemainingPct,
        flightTimeSec: sim.time,
        baseCoins: testCoins,
        smoothLandingBonus: 0,
        efficiencyBonus: 0,
        comfortBonus: 0,
        contractBonus: 0,
        fleetIncome,
        totalCoins: testCoins + fleetIncome,
        grade: 'TEST',
        feedback: `${reason} — Factory airframe damping is critically low (ζ=${metrics.shortPeriod.zeta.toFixed(2)}). Design Lab is now UNLOCKED so you can shift CG forward & enlarge the tail!`,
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
      avgComfort,
      fuelRemainingPct,
      flightTimeSec: sim.time,
      baseCoins: 80,
      smoothLandingBonus: 0,
      efficiencyBonus: 0,
      comfortBonus: 0,
      contractBonus: 0,
      fleetIncome: Math.round(fleetIncome * 0.25),
      totalCoins: 80 + Math.round(fleetIncome * 0.25),
      grade: 'C',
      feedback: `${reason} Open the Design Lab to improve damping ratio ζ and stall margin, or retry the approach.`,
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

  const baseCoins = Math.round(mission.baseReward * classMult);
  const sinkRatio = clamp(1 - sim.touchdownSinkMs / Math.max(1, mission.maxLandingSinkMs), 0, 1);
  const smoothLandingBonus = sim.hardLandingFlag
    ? 0
    : Math.round(baseCoins * (0.18 + 0.42 * sinkRatio) * bonuses.comfortMult);
  const efficiencyBonus = Math.round(
    baseCoins * ((metrics.efficiencyScore / 100) * 0.35 + (fuelRemainingPct / 100) * 0.15) * (1 + bonuses.fuelSave)
  );
  const comfortBonus = Math.round(
    baseCoins * ((avgComfort / 100) * 0.28) * bonuses.comfortMult
  );
  const preContract = baseCoins + smoothLandingBonus + efficiencyBonus + comfortBonus;
  const contractBonus = Math.round(preContract * (bonuses.flightMult - 1 + (bonuses.speedMult - 1) * 0.5));
  const totalCoins = preContract + contractBonus + fleetIncome;

  let grade: FlightResult['grade'] = 'B';
  if (sim.hardLandingFlag) {
    grade = isLevel1Tutorial ? 'TEST' : 'C';
  } else if (sim.touchdownSinkMs < 1.35 && avgComfort >= 78) {
    grade = 'S';
  } else if (sim.touchdownSinkMs < 2.25 && avgComfort >= 62) {
    grade = 'A';
  }

  const feedback = sim.hardLandingFlag
    ? isLevel1Tutorial
      ? `Rough touchdown (${sim.touchdownSinkMs.toFixed(1)} m/s sink)! Factory CG & tail area caused heavy pitch oscillation (ζ=${metrics.shortPeriod.zeta.toFixed(2)}). Design Lab is now UNLOCKED — optimize your airframe and nail a butter-smooth landing!`
      : `Hard landing (${sim.touchdownSinkMs.toFixed(1)} m/s). Tune CG Position & Tail Area for smoother flare control.`
    : isLevel1Tutorial
      ? `Impressive maiden touchdown (${sim.touchdownSinkMs.toFixed(1)} m/s) despite unstable factory trim! Design Lab is now UNLOCKED — tune your aircraft to maximize Coin yield!`
      : grade === 'S'
        ? `Butter touchdown (${sim.touchdownSinkMs.toFixed(1)} m/s)! Crisp 2nd-order handling (ζ=${metrics.shortPeriod.zeta.toFixed(2)}) earned peak passenger bonuses.`
        : `Safe arrival at ${mission.destination} (${sim.touchdownSinkMs.toFixed(1)} m/s). Upgrade airframe parameters to boost efficiency and speed.`;

  return {
    missionId: mission.id,
    success: true,
    tutorialComplete: mission.id === 1,
    crashed: false,
    hardLanding: sim.hardLandingFlag,
    touchdownSinkMs: sim.touchdownSinkMs,
    touchdownSpeedKt: sim.touchdownSpeedKt,
    touchdownPitchDeg: sim.touchdownPitchDeg,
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
    feedback,
  };
}

/**
 * Advances the flight simulation by dt seconds using fixed substeps integrating
 * the aircraft's exact 2nd-order Short-Period Pitch and Propulsion Transfer Functions.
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
  if (sim.phase === 'COMPLETE' || sim.phase === 'CRASHED') {
    return metrics;
  }

  const dtTotal = clamp(dtRaw, 0.001, 0.05);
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

    // 1. 2nd-Order Propulsion Spool Transfer Function:
    //    d2T/dt2 + 2*zeta_T*wn_T*(dT/dt) + wn_T^2 * T = wn_T^2 * throttleCmd
    const effectiveThrottle = sim.fuelKg > 0 ? sim.throttleCmd : 0;
    const thrustAccel =
      propTf.wn * propTf.wn * (effectiveThrottle - sim.thrustNorm) -
      2 * propTf.zeta * propTf.wn * sim.thrustNormDot;
    sim.thrustNormDot += thrustAccel * dt;
    sim.thrustNorm = clamp(sim.thrustNorm + sim.thrustNormDot * dt, 0, 1.05);

    const thrustN = sim.thrustNorm * metrics.maxThrustN;
    sim.thrustN = thrustN;

    // Fuel consumption
    const burnRateKgPerSec =
      (metrics.fuelBurnKgPerMin / 60) * (0.12 + 0.88 * sim.thrustNorm) * (1 - bonuses.fuelSave);
    sim.fuelKg = Math.max(0, sim.fuelKg - burnRateKgPerSec * dt);

    // Propeller / fan visual spin
    sim.propAngle += dt * (8 + 38 * sim.thrustNorm);

    // Atmospheric gust / turbulence excitation (noticeably excites underdamped airframes!)
    const gustScale = mission.windStrength * overrides.windGustScale;
    const gustWave =
      Math.sin(sim.time * 1.45) * 0.45 +
      Math.sin(sim.time * 3.1 + 1.2) * 0.35 +
      Math.cos(sim.time * 5.3) * 0.2;
    const altitudeFactor = sim.onGround ? 0 : clamp(sim.alt / 120, 0.25, 1.0);
    const gustTorque = (gustWave * 0.095 * gustScale + externalGustPulse * 0.38) * altitudeFactor;
    sim.gustForce = gustTorque;

    // Dynamic pressure
    const vEff = Math.max(1, sim.speed);
    const qDyn = 0.5 * RHO * sim.speed * sim.speed;

    // Airspeed effectiveness scaling for elevator & pitch dynamics
    const speedAuthority = clamp(sim.speed / Math.max(18, metrics.stallSpeedMs * 0.85), 0.08, 1.35);

    if (sim.onGround) {
      // GROUND ROLL PHYSICS
      const overDepartureRunway = sim.x <= sim.departureRunwayEndX;
      const overDestRunway = sim.x >= sim.destRunwayStartX && sim.x <= sim.destRunwayEndX;

      // Ground lift & drag
      const clGround = clamp(metrics.cl0 + metrics.clAlpha * sim.alpha, -0.2, metrics.clMax);
      const cdGround = metrics.cd0 + kInduced * clGround * clGround;
      const liftN = qDyn * S * clGround;
      const dragN = qDyn * S * cdGround;
      sim.liftN = liftN;
      sim.dragN = dragN;

      // Braking when throttle is low after touchdown on destination runway
      const isBraking = sim.touchdownRecorded && sim.throttleCmd < 0.15;
      const rollingMu = isBraking ? 0.24 : 0.022;
      const normalForce = Math.max(0, weightN - liftN);
      const frictionN = normalForce * rollingMu;

      const accelX = (thrustN - dragN - (sim.vx > 0.2 ? frictionN : 0)) / metrics.totalMass;
      sim.vx = Math.max(0, sim.vx + accelX * dt);
      sim.vy = 0;
      sim.speed = sim.vx;
      sim.gamma = 0;
      sim.x += sim.vx * dt;
      sim.alt = 0;
      sim.gearCompression = clamp(normalForce / weightN * 0.65, 0, 1);

      // Rotation on runway via pitch stick once speed approaches rotation speed
      const rotSpeed = metrics.stallSpeedMs * 0.82;
      if (sim.speed >= rotSpeed && sim.pitchCmd > 0.05 && !sim.touchdownRecorded) {
        const targetRotAlpha = clamp(sim.pitchCmd * 0.22 * sp.gain, 0, 0.24);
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

      // Liftoff condition!
      if (!sim.touchdownRecorded && liftN > weightN * 1.015 && sim.speed >= metrics.stallSpeedMs * 0.90) {
        sim.onGround = false;
        sim.vy = Math.max(1.8, (liftN - weightN) / metrics.totalMass * 0.8);
        sim.gamma = Math.atan2(sim.vy, Math.max(5, sim.vx));
        sim.pitch = sim.gamma + sim.alpha;
        sim.phase = 'CLIMB';
      }

      // Runway overrun check on takeoff
      if (!sim.touchdownRecorded && !overDepartureRunway && sim.x > sim.departureRunwayEndX + 25) {
        sim.phase = 'CRASHED';
        sim.result = finalizeFlightResult(
          sim,
          mission,
          metrics,
          save,
          true,
          'Runway overrun on takeoff — push Throttle higher and pull Pitch up to rotate!'
        );
        return metrics;
      }

      // Successful rollout stop on destination runway!
      if (sim.touchdownRecorded) {
        if (!overDestRunway && sim.x > sim.destRunwayEndX + 20) {
          sim.phase = 'CRASHED';
          sim.result = finalizeFlightResult(
            sim,
            mission,
            metrics,
            save,
            true,
            'Overran the destination skyport deck — reduce Throttle earlier on approach!'
          );
          return metrics;
        }
        if (sim.speed < 7.5 || (sim.x > sim.destRunwayStartX + mission.runwayLengthM * 0.58 && sim.speed < 20)) {
          sim.phase = 'COMPLETE';
          sim.result = finalizeFlightResult(sim, mission, metrics, save, false, 'Landed');
          return metrics;
        }
      }
    } else {
      // AIRBORNE 2ND-ORDER TRANSFER FUNCTION FLIGHT DYNAMICS
      // Equilibrium trim AoA for level flight at current speed
      const clLevel = clamp(weightN / Math.max(100, qDyn * S), 0.08, metrics.clMax * 0.9);
      const alphaTrim = clamp((clLevel - metrics.cl0) / Math.max(1.5, metrics.clAlpha), -0.08, 0.22);

      // 2nd-order Short-Period Transfer Function ODE:
      //   d2(alpha)/dt2 + 2*zeta_sp*wn_sp*(dalpha/dt) + wn_sp^2*(alpha - alpha_trim) = K_sp*wn_sp^2*(pitchCmd*0.24) + gust
      // Notice: if zeta_sp is low (Level 1 stock plane: ~0.21), pitch oscillates strongly and is hard to flare!
      // If unstable (negative static margin), natural pitch divergence kicks in!
      const wnEff = sp.wn * clamp(0.65 + 0.45 * speedAuthority, 0.5, 1.45);
      const zetaEff = sp.stable ? sp.zeta : -0.14;
      const cmdAoA = sim.pitchCmd * 0.23 * sp.gain * speedAuthority;

      // Subtle pilot-induced sensitivity amplification when very underdamped
      const alphaErr = sim.alpha - alphaTrim;
      const alphaAccel =
        wnEff * wnEff * (cmdAoA - alphaErr) -
        2 * zetaEff * wnEff * sim.alphaDot +
        gustTorque * wnEff * wnEff;

      sim.alphaDot = clamp(sim.alphaDot + alphaAccel * dt, -2.4, 2.4);
      sim.alpha = clamp(sim.alpha + sim.alphaDot * dt, -0.34, 0.42);

      // Aerodynamic lift with realistic stall drop-off above critical AoA (~15-18 deg)
      const alphaStall = (metrics.clMax - metrics.cl0) / Math.max(1.5, metrics.clAlpha);
      let cl: number;
      if (sim.alpha <= alphaStall) {
        cl = metrics.cl0 + metrics.clAlpha * sim.alpha;
        sim.stallWarning = sim.alpha > alphaStall * 0.86 || sim.speed < metrics.stallSpeedMs * 1.06;
      } else {
        // Post-stall lift drop & nose-drop buffet
        const excess = sim.alpha - alphaStall;
        cl = Math.max(0.35, metrics.clMax - 2.6 * excess);
        sim.stallWarning = true;
        sim.alphaDot -= 1.8 * excess * dt;
      }

      const cd = metrics.cd0 + kInduced * cl * cl + (sim.stallWarning && sim.alpha > alphaStall ? 0.14 : 0);
      const liftN = qDyn * S * cl;
      const dragN = qDyn * S * cd;
      sim.liftN = liftN;
      sim.dragN = dragN;
      sim.loadFactorG = clamp(liftN / weightN, -1.5, 4.5);

      // Longitudinal equations of motion (naturally exhibits 2nd-order Phugoid mode!)
      const vDot = (thrustN * Math.cos(sim.alpha) - dragN - weightN * Math.sin(sim.gamma)) / metrics.totalMass;
      const gammaDot =
        (liftN + thrustN * Math.sin(sim.alpha) - weightN * Math.cos(sim.gamma)) /
        Math.max(500, metrics.totalMass * vEff);

      sim.speed = clamp(sim.speed + vDot * dt, 10, metrics.cruiseSpeedMs * 1.65);
      sim.overspeedWarning = sim.speed > metrics.cruiseSpeedMs * 1.38;

      const prevPitch = sim.pitch;
      sim.gamma = clamp(sim.gamma + gammaDot * dt, -0.58, 0.58);
      sim.pitch = clamp(sim.gamma + sim.alpha, -0.68, 0.68);
      sim.pitchRate = (sim.pitch - prevPitch) / dt;

      sim.vx = sim.speed * Math.cos(sim.gamma);
      sim.vy = sim.speed * Math.sin(sim.gamma);
      sim.x += sim.vx * dt;
      sim.alt += sim.vy * dt;
      sim.gearCompression = Math.max(0, sim.gearCompression - 3 * dt);

      // Track passenger comfort (penalize violent pitch oscillation & high G excursions!)
      const pitchJitter = Math.abs(sim.pitchRate) * 26 + Math.abs(sim.loadFactorG - 1) * 32;
      const instComfort = clamp(100 - pitchJitter, 10, 100);
      sim.comfortAccum += instComfort * dt;
      sim.comfortSamples += dt;

      // Update mission phase
      const distToDest = sim.destRunwayStartX - sim.x;
      if (sim.alt >= mission.targetAltMin && sim.alt <= mission.targetAltMax) {
        sim.reachedCruiseCorridor = true;
        sim.cruiseTimeInCorridor += dt;
      }
      if (distToDest <= 1550) {
        sim.phase = 'APPROACH';
      } else if (sim.reachedCruiseCorridor) {
        sim.phase = 'CRUISE';
      } else {
        sim.phase = 'CLIMB';
      }

      // Ground / Skyport Deck contact check!
      if (sim.alt <= 0) {
        sim.alt = 0;
        const sinkRate = Math.abs(Math.min(0, sim.vy));
        const pitchDeg = (sim.pitch * 180) / Math.PI;
        const speedKt = sim.speed * 1.94384;
        const overDestRunway = sim.x >= sim.destRunwayStartX - 35 && sim.x <= sim.destRunwayEndX;
        const overDepartureRunway = sim.x <= sim.departureRunwayEndX + 30;

        sim.touchdownSinkMs = sinkRate;
        sim.touchdownSpeedKt = speedKt;
        sim.touchdownPitchDeg = pitchDeg;

        if (!overDestRunway && !overDepartureRunway) {
          // Missed the runway deck -> ocean splash / terrain crash
          sim.phase = 'CRASHED';
          sim.result = finalizeFlightResult(
            sim,
            mission,
            metrics,
            save,
            true,
            sim.x < sim.destRunwayStartX
              ? 'Touched down short of the destination runway deck!'
              : 'Overshot past the destination runway deck!'
          );
          return metrics;
        }

        if (overDepartureRunway && sim.time > 4 && !sim.reachedCruiseCorridor) {
          // Bounced back onto departure strip cleanly if gentle, else crash
          if (sinkRate > 6.5 || pitchDeg < -10) {
            sim.phase = 'CRASHED';
            sim.result = finalizeFlightResult(
              sim,
              mission,
              metrics,
              save,
              true,
              'Hard impact on departure runway! Keep steady positive pitch during climb-out.'
            );
            return metrics;
          }
          sim.onGround = true;
          sim.vy = 0;
          sim.gamma = 0;
          continue;
        }

        // Destination runway touchdown evaluation!
        const extremeCrashSink = mission.maxLandingSinkMs * 2.15;
        if (sinkRate > extremeCrashSink || pitchDeg < -11) {
          sim.phase = 'CRASHED';
          sim.result = finalizeFlightResult(
            sim,
            mission,
            metrics,
            save,
            true,
            `Severe landing impact (${sinkRate.toFixed(1)} m/s sink, pitch ${pitchDeg.toFixed(1)}°)!`
          );
          return metrics;
        }

        // Landed on destination runway!
        sim.onGround = true;
        sim.touchdownRecorded = true;
        sim.hardLandingFlag = sinkRate > mission.maxLandingSinkMs;
        sim.vy = 0;
        sim.gamma = 0;
        sim.gearCompression = clamp(sinkRate / 6, 0.3, 1.0);
        sim.phase = 'ROLLOUT';
        // Auto-assist throttle cut on touchdown for crisp arcade-sim satisfaction
        if (sim.throttleCmd > 0.25) {
          sim.throttleCmd = 0.05;
        }
      }
    }
  }

  // Record telemetry sample ~15 Hz for live oscilloscope & Admin Panel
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
