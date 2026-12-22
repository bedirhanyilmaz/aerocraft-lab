import {
  AdminOverrides,
  AeroMetrics,
  AircraftClassId,
  ComplexNumber,
  DesignParams,
  ParamKey,
  SecondOrderTF,
} from '../types/game';
import { AIRCRAFT_CLASSES } from './aircraftCatalog';

const G = 9.81;
const RHO = 1.225; // sea-level air density kg/m^3

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function buildSecondOrderTF(
  name: string,
  symbol: string,
  inputLabel: string,
  outputLabel: string,
  gain: number,
  wnRaw: number,
  zetaRaw: number,
  unstableFlag = false
): SecondOrderTF {
  const wn = Math.max(0.05, wnRaw);
  const zeta = zetaRaw;
  const stable = !unstableFlag && zeta > 0.02 && wnRaw > 0.05;

  let poles: [ComplexNumber, ComplexNumber];
  let wd = 0;

  if (unstableFlag || wnRaw <= 0.05) {
    const r = Math.max(0.25, Math.abs(wnRaw));
    poles = [
      { re: r * 0.85, im: 0 },
      { re: -r * 1.4, im: 0 },
    ];
  } else if (zeta < 1) {
    wd = wn * Math.sqrt(Math.max(0, 1 - zeta * zeta));
    poles = [
      { re: -zeta * wn, im: wd },
      { re: -zeta * wn, im: -wd },
    ];
  } else {
    const root = wn * Math.sqrt(Math.max(0, zeta * zeta - 1));
    poles = [
      { re: -zeta * wn + root, im: 0 },
      { re: -zeta * wn - root, im: 0 },
    ];
  }

  let overshootPct = 0;
  if (!stable) {
    overshootPct = 200;
  } else if (zeta < 1 && zeta > 0.01) {
    overshootPct = Math.exp((-Math.PI * zeta) / Math.sqrt(1 - zeta * zeta)) * 100;
  }

  const settlingTime = stable
    ? zeta < 1
      ? 4 / Math.max(0.05, zeta * wn)
      : 4 / Math.max(0.05, Math.abs(poles[0].re))
    : 99.9;

  const riseTime = stable
    ? zeta < 1
      ? (Math.PI - Math.acos(clamp(zeta, -0.99, 0.99))) / Math.max(0.08, wd || wn)
      : (1.5 + 1.4 * zeta) / wn
    : 99.9;

  let status: SecondOrderTF['status'] = 'OPTIMAL';
  if (!stable || zeta <= 0.08) {
    status = 'UNSTABLE';
  } else if (zeta < 0.45) {
    status = 'UNDERDAMPED';
  } else if (zeta > 1.12) {
    status = 'OVERDAMPED';
  } else {
    status = 'OPTIMAL';
  }

  const a0 = unstableFlag ? -wn * wn : wn * wn;
  const a1 = 2 * zeta * wn;
  const num = gain * Math.abs(a0);

  return {
    name,
    symbol,
    inputLabel,
    outputLabel,
    gain,
    wn,
    zeta,
    wd,
    poles,
    overshootPct: Math.min(200, overshootPct),
    settlingTime: Math.min(99.9, settlingTime),
    riseTime: Math.min(99.9, riseTime),
    stable,
    status,
    num,
    a1,
    a0,
  };
}

/**
 * Analytically evaluates the unit step response y(t) of a 2nd-order transfer function:
 * G(s) = K * wn^2 / (s^2 + 2*zeta*wn*s + wn^2)
 */
export function evaluateStepResponse(tf: SecondOrderTF, t: number): number {
  if (t <= 0) return 0;
  const K = tf.gain;
  const wn = tf.wn;
  const z = tf.zeta;

  if (!tf.stable || tf.a0 < 0) {
    // Divergent unstable response bounded for visual plotting
    const growth = Math.min(2.6, 0.35 * (Math.exp(Math.min(2.2, 0.65 * t)) - 1));
    return K * (growth + 0.3 * Math.sin(wn * t));
  }

  if (Math.abs(z - 1) < 0.005) {
    // Critically damped
    return K * (1 - Math.exp(-wn * t) * (1 + wn * t));
  }

  if (z < 1) {
    // Underdamped
    const sqrtTerm = Math.sqrt(Math.max(1e-6, 1 - z * z));
    const wd = wn * sqrtTerm;
    const phi = Math.atan2(sqrtTerm, z);
    return K * (1 - (Math.exp(-z * wn * t) / sqrtTerm) * Math.sin(wd * t + phi));
  }

  // Overdamped
  const s = Math.sqrt(Math.max(1e-6, z * z - 1));
  const p1 = wn * (z - s);
  const p2 = wn * (z + s);
  const y = 1 - (p2 * Math.exp(-p1 * t) - p1 * Math.exp(-p2 * t)) / Math.max(1e-6, p2 - p1);
  return K * y;
}

/**
 * Evaluates frequency response (Bode magnitude in dB and phase in degrees) at frequency w (rad/s)
 */
export function evaluateBodePoint(tf: SecondOrderTF, w: number): { magDb: number; phaseDeg: number } {
  const re = tf.a0 - w * w;
  const im = tf.a1 * w;
  const denomMag = Math.max(1e-6, Math.hypot(re, im));
  const mag = Math.abs(tf.num) / denomMag;
  const magDb = 20 * Math.log10(Math.max(1e-4, mag));
  const phaseRad = -Math.atan2(im, re);
  return { magDb, phaseDeg: (phaseRad * 180) / Math.PI };
}

/**
 * Computes complete aerodynamic, mass/inertia, stability, and 2nd-order transfer function metrics
 * for an aircraft design. Genuine engineering trade-offs ensure neither maxing nor minimizing
 * parameters yields optimal results.
 */
export function computeAeroMetrics(
  classId: AircraftClassId,
  params: DesignParams,
  overrides?: Partial<AdminOverrides>
): AeroMetrics {
  const spec = AIRCRAFT_CLASSES[classId];
  const b = params.wingspan;
  const S = params.wingArea;
  const sweepDeg = params.wingSweep;
  const sweepRad = (sweepDeg * Math.PI) / 180;
  const St = params.tailArea;
  const lt = params.tailArm;
  const cg = params.cgPos;
  const camber = params.airfoilCamber;
  const powerKw = params.enginePower;

  // 1. Wing & Tail Geometry
  const aspectRatio = (b * b) / S;
  const mac = S / b;
  const tailVolumeVh = (St * lt) / (S * mac);

  // 2. Nonlinear Structural Mass & Pitch Inertia (Strong trade-offs against maxing dimensions!)
  // Wing bending stress scales superlinearly with span^2.12
  const wingMass = 14.5 * S + 0.72 * Math.pow(b, 2.12) * (1 + 0.006 * sweepDeg);
  const boomMass = 22 * Math.pow(lt, 1.42);
  const tailSurfaceMass = 15.5 * St;
  const tailMass = tailSurfaceMass + boomMass;
  const engineMass = 0.29 * powerKw;
  const totalMass = spec.baseFuselageMass + wingMass + tailMass + engineMass;

  // Pitch Moment of Inertia Iy (tailArm increases damping, but also increases Iy quadratically!)
  const inertiaIy =
    spec.baseInertiaIy +
    tailSurfaceMass * lt * lt * 1.15 +
    boomMass * lt * lt * 0.34 +
    wingMass * mac * mac * 0.45 +
    engineMass * 2.8;

  // 3. Aerodynamic Coefficients
  const cosL = Math.cos(sweepRad);
  const tanL = Math.tan(sweepRad);
  // Finite swept wing lift curve slope (Helmbold/Polhamus)
  const clAlpha =
    (2 * Math.PI * aspectRatio * cosL) /
    (2 + Math.sqrt(4 + aspectRatio * aspectRatio * (1 + tanL * tanL)));

  // Downwash efficiency and tail lift slope
  const etaTail = 0.88;
  const downwashTerm = clamp(1 - (2 * clAlpha) / (Math.PI * Math.max(2.5, aspectRatio)), 0.42, 0.86);
  const clAlphaTail = 3.75 * etaTail;

  // Neutral Point (% MAC) and Static Margin
  const neutralPoint =
    0.25 +
    0.0024 * sweepDeg +
    etaTail * tailVolumeVh * (clAlphaTail / Math.max(1.5, clAlpha)) * downwashTerm;
  const staticMargin = neutralPoint - cg;

  // Lift parameters
  const cl0 = 0.14 + 0.088 * camber;
  const arClBonus = 0.024 * Math.min(aspectRatio, 13);
  const sweepStallPenalty = 0.0065 * sweepDeg;
  const clMax = clamp(1.32 + 0.125 * camber + arClBonus - sweepStallPenalty, 1.05, 2.45);

  // Oswald span efficiency factor (peaks around moderate AR & low-mid sweep)
  const oswaldE = clamp(
    (1.78 * (1 - 0.045 * Math.pow(aspectRatio, 0.68)) - 0.64) * (1 - 0.0038 * sweepDeg),
    0.50,
    0.91
  );

  // Zero-lift drag + trim drag penalty for overly forward CG or oversized tail/camber
  const camberDrag = 0.00145 * camber * camber;
  const tailDrag = 0.0125 * (St / S) + 0.00075 * (lt / Math.max(0.8, mac));
  const engineNacelleDrag = 0.0000011 * powerKw;
  const trimDrag = 0.055 * Math.pow(Math.max(0, staticMargin - 0.10), 2);
  const cd0 = spec.baseCd0 + camberDrag + tailDrag + engineNacelleDrag + trimDrag;

  // Lift-to-Drag maximum
  const kInduced = 1 / (Math.PI * oswaldE * aspectRatio);
  const ldMax = 1 / (2 * Math.sqrt(Math.max(1e-5, cd0 * kInduced)));

  // 4. Performance Envelope (Stall speed, Cruise speed, Thrust-to-Weight)
  const weightN = totalMass * G;
  const stallSpeedMs = Math.sqrt((2 * weightN) / (RHO * S * clMax));
  const stallSpeedKt = stallSpeedMs * 1.94384;

  const maxThrustN = powerKw * spec.thrustPerKw;
  const thrustToWeight = maxThrustN / weightN;
  const wingLoading = totalMass / S;

  // Sweep reduces transonic/high-speed drag above ~60 m/s
  const highSpeedCd = cd0 * (1 - 0.0065 * Math.min(32, sweepDeg));
  const cruiseThrust = maxThrustN * 0.76;
  // Iterative equilibrium for cruise speed where D(V) = cruiseThrust
  let vCruise = Math.max(stallSpeedMs * 1.45, 55);
  for (let i = 0; i < 10; i++) {
    const q = 0.5 * RHO * vCruise * vCruise;
    const clReq = clamp(weightN / Math.max(1, q * S), 0.05, clMax);
    const cdTotal = highSpeedCd + kInduced * clReq * clReq;
    const drag = q * S * cdTotal;
    const ratio = cruiseThrust / Math.max(1, drag);
    vCruise = clamp(vCruise * Math.pow(ratio, 0.36), stallSpeedMs * 1.15, 290);
  }
  const cruiseSpeedMs = vCruise;
  const cruiseSpeedKt = cruiseSpeedMs * 1.94384;

  // Fuel burn (kg/min): scales with power used & drag penalty
  const fuelBurnKgPerMin = (powerKw * 0.0052) * (1 + 0.18 * (totalMass / (spec.baseFuselageMass * 2.2)));

  // 5. Longitudinal Stability Derivatives & 2nd-Order Transfer Functions
  const vRef = clamp(stallSpeedMs * 1.55, 34, 130);
  const qRef = 0.5 * RHO * vRef * vRef;

  // Dimensional stability derivatives
  const cmAlpha = -clAlpha * staticMargin;
  const cmq = -3.85 * etaTail * clAlphaTail * tailVolumeVh * (lt / Math.max(0.8, mac));
  const cmDe = -1.75 * etaTail * tailVolumeVh / (1 + 2.1 * Math.max(0, staticMargin - 0.18));

  const mAlpha = ((qRef * S * mac) / inertiaIy) * cmAlpha;
  const mq = ((qRef * S * mac * mac) / (2 * vRef * inertiaIy)) * cmq;
  const zAlphaOverV = -((qRef * S) / (totalMass * vRef)) * (clAlpha + cd0);
  const mDe = ((qRef * S * mac) / inertiaIy) * cmDe;

  const dampMult = overrides?.dampingMultiplier ?? 1.0;
  const wnMult = overrides?.wnMultiplier ?? 1.0;

  // Short-Period 2nd-order mode: s^2 + 2*zeta*wn*s + wn^2
  const wnSpSq = -mAlpha + mq * zAlphaOverV;
  const spUnstable = staticMargin <= 0.01 || wnSpSq <= 0.10;
  const wnSp = (spUnstable ? Math.sqrt(Math.max(0.25, Math.abs(wnSpSq))) : Math.sqrt(wnSpSq)) * wnMult;

  // Damping ratio zeta_sp naturally starts ~0.23 on stock CX-04 (aft CG + small tail)
  // and rises into sweet spot 0.65-0.80 when CG is moved forward & tailArea/tailArm tuned!
  const twoZetaWnRaw = -(mq + zAlphaOverV);
  // Aft CG proximity nonlinearly erodes effective pitch damping near neutral point
  const marginDampingFactor = clamp((staticMargin - 0.005) / 0.115, 0.25, 1.38);
  const zetaSp = spUnstable
    ? -0.18
    : clamp((twoZetaWnRaw / Math.max(0.2, 2 * wnSp)) * marginDampingFactor * dampMult, 0.08, 1.85);

  // Short-period DC gain K_sp (rad of AoA per full elevator deflection)
  // Too-forward CG (huge SM) weakens pitch authority (low K_sp -> sluggish flare!)
  const gainSp = clamp(
    (Math.abs(mDe) / Math.max(0.35, Math.abs(wnSpSq))) * 0.92,
    0.20,
    1.85
  );

  const shortPeriod = buildSecondOrderTF(
    'Short-Period Pitch Mode',
    'G_sp(s) = Δα(s) / δ_e(s)',
    'Pitch Stick δ_e',
    'Angle of Attack Δα',
    gainSp,
    wnSp,
    zetaSp,
    spUnstable
  );

  // Phugoid (Long-Period Speed/Altitude Exchange) 2nd-order mode
  const wnPh = (Math.SQRT2 * G) / Math.max(25, cruiseSpeedMs);
  const phugoidMarginPenalty = staticMargin < 0.06 ? 0.55 : 1.0;
  const zetaPh = clamp((1 / (Math.SQRT2 * Math.max(3, ldMax))) * 3.2 * phugoidMarginPenalty, 0.03, 0.85);
  const phugoid = buildSecondOrderTF(
    'Phugoid Airspeed Mode',
    'G_ph(s) = ΔV(s) / δ_T(s)',
    'Thrust Step ΔT',
    'Airspeed ΔV',
    1.0,
    wnPh,
    zetaPh,
    false
  );

  // Propulsion / Throttle Spool 2nd-order mode
  const wnThr = spec.propulsion === 'turboprop' ? 2.55 : 1.75;
  const zetaThr = spec.propulsion === 'turboprop' ? 0.78 : 0.86;
  const propulsion = buildSecondOrderTF(
    'Propulsion Spool Dynamics',
    'G_T(s) = T(s) / δ_thr(s)',
    'Throttle Lever δ_thr',
    'Net Thrust T',
    1.0,
    wnThr,
    zetaThr,
    false
  );

  // 6. Optimization Scoring (Nonlinear peaks — cannot cheese by maxing or minimizing!)
  // Handling peaks at zeta_sp ≈ 0.72, staticMargin ≈ 0.14..0.22, gainSp ≈ 0.55..1.15
  const zetaScore = shortPeriod.stable
    ? 100 * Math.exp(-Math.pow((zetaSp - 0.72) / 0.34, 2))
    : 5;
  const smScore =
    staticMargin <= 0.01
      ? 5
      : 100 * Math.exp(-Math.pow((staticMargin - 0.175) / 0.125, 2));
  const authorityScore = 100 * Math.exp(-Math.pow((gainSp - 0.82) / 0.52, 2));
  const handlingScore = clamp(
    Math.round(zetaScore * 0.52 + smScore * 0.28 + authorityScore * 0.20),
    4,
    100
  );

  // Efficiency peaks with high L/D, low fuel burn per seat-km, and reasonable stall speed
  const ldTarget = spec.propulsion === 'turboprop' ? 14.5 : 17.5;
  const ldScore = clamp((ldMax / ldTarget) * 100, 10, 100);
  const seatFuelRatio = (cruiseSpeedKt * spec.passengers) / Math.max(0.5, fuelBurnKgPerMin * 60);
  const baseSeatFuel = spec.propulsion === 'turboprop' ? 18 : 34;
  const burnScore = clamp((seatFuelRatio / baseSeatFuel) * 100, 10, 100);
  const stallPenalty = stallSpeedKt > 82 ? (stallSpeedKt - 82) * 1.6 : 0;
  const efficiencyScore = clamp(Math.round(ldScore * 0.58 + burnScore * 0.42 - stallPenalty), 8, 100);

  // Speed & Climb score
  const targetCruiseKt = spec.propulsion === 'turboprop' ? 235 : 350;
  const speedScore = clamp(
    Math.round((cruiseSpeedKt / targetCruiseKt) * 70 + clamp(thrustToWeight / 0.38, 0, 1) * 30),
    10,
    100
  );

  // Passenger Comfort (smooth damping + low wing-loading bump sensitivity)
  const comfortScore = clamp(
    Math.round(handlingScore * 0.72 + clamp(wingLoading / 170, 0.38, 1) * 28),
    8,
    100
  );

  const overallScore = clamp(
    Math.round(handlingScore * 0.38 + efficiencyScore * 0.30 + speedScore * 0.16 + comfortScore * 0.16),
    5,
    100
  );

  let stabilityLabel: AeroMetrics['stabilityLabel'] = 'OPTIMAL';
  if (!shortPeriod.stable || staticMargin <= 0.02) {
    stabilityLabel = 'CRITICAL';
  } else if (zetaSp < 0.44) {
    stabilityLabel = 'OSCILLATORY';
  } else if (zetaSp > 1.15 || gainSp < 0.30) {
    stabilityLabel = 'SLUGGISH';
  } else if (handlingScore >= 76) {
    stabilityLabel = 'OPTIMAL';
  } else {
    stabilityLabel = 'STABLE';
  }

  let wingShapeLabel: AeroMetrics['wingShapeLabel'] = 'STRAIGHT';
  if (sweepDeg >= 27) wingShapeLabel = 'CYBER-DELTA';
  else if (sweepDeg >= 16) wingShapeLabel = 'SWEPT';
  else if (sweepDeg >= 7) wingShapeLabel = 'TAPERED';

  return {
    totalMass,
    wingMass,
    tailMass,
    engineMass,
    inertiaIy,
    aspectRatio,
    mac,
    tailVolumeVh,
    oswaldE,
    clAlpha,
    cl0,
    clMax,
    cd0,
    trimDrag,
    ldMax,
    neutralPoint,
    staticMargin,
    stallSpeedMs,
    stallSpeedKt,
    cruiseSpeedMs,
    cruiseSpeedKt,
    maxThrustN,
    thrustToWeight,
    wingLoading,
    fuelBurnKgPerMin,
    wingShapeLabel,
    shortPeriod,
    phugoid,
    propulsion,
    handlingScore,
    efficiencyScore,
    speedScore,
    comfortScore,
    overallScore,
    stabilityLabel,
  };
}

/**
 * Generates an NxN surface grid over two chosen design parameters for the 3D Isometric Stability Surface plot.
 */
export function sampleOptimizationSurface(
  classId: AircraftClassId,
  baseParams: DesignParams,
  xKey: ParamKey,
  yKey: ParamKey,
  metric: 'overall' | 'handling' | 'efficiency' | 'zeta',
  steps = 15,
  overrides?: Partial<AdminOverrides>
): {
  xValues: number[];
  yValues: number[];
  zGrid: number[][];
  currentXNorm: number;
  currentYNorm: number;
  currentZ: number;
} {
  const bounds = AIRCRAFT_CLASSES[classId].bounds;
  const xB = bounds[xKey];
  const yB = bounds[yKey];

  const xValues: number[] = [];
  const yValues: number[] = [];
  for (let i = 0; i < steps; i++) {
    xValues.push(xB.min + (i / (steps - 1)) * (xB.max - xB.min));
    yValues.push(yB.min + (i / (steps - 1)) * (yB.max - yB.min));
  }

  const readZ = (m: AeroMetrics): number => {
    if (metric === 'handling') return m.handlingScore / 100;
    if (metric === 'efficiency') return m.efficiencyScore / 100;
    if (metric === 'zeta') return clamp(m.shortPeriod.zeta / 1.2, 0, 1);
    return m.overallScore / 100;
  };

  const zGrid: number[][] = [];
  for (let iy = 0; iy < steps; iy++) {
    const row: number[] = [];
    for (let ix = 0; ix < steps; ix++) {
      const testParams: DesignParams = {
        ...baseParams,
        [xKey]: xValues[ix],
        [yKey]: yValues[iy],
      };
      const m = computeAeroMetrics(classId, testParams, overrides);
      row.push(readZ(m));
    }
    zGrid.push(row);
  }

  const currentMetrics = computeAeroMetrics(classId, baseParams, overrides);
  const currentXNorm = clamp((baseParams[xKey] - xB.min) / Math.max(1e-6, xB.max - xB.min), 0, 1);
  const currentYNorm = clamp((baseParams[yKey] - yB.min) / Math.max(1e-6, yB.max - yB.min), 0, 1);

  return {
    xValues,
    yValues,
    zGrid,
    currentXNorm,
    currentYNorm,
    currentZ: readZ(currentMetrics),
  };
}
