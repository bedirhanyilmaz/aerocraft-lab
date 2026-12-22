import { AeroMetrics, AircraftClassId, DesignParams } from '../types/game';
import { AIRCRAFT_CLASSES } from '../sim/aircraftCatalog';
import { clamp } from '../sim/flightDynamics';

const INK = '#060d17';
const HULL_LIGHT = '#eaf4ff';
const HULL_MID = '#bfd3e8';
const HULL_SHADOW = '#7d98b6';
const COCKPIT_DARK = '#0c1f35';
const COCKPIT_GLINT = '#7ff3ff';
const CORAL = '#ff4d79';
const LIME = '#9dff47';
const CYAN = '#26e8ff';

/**
 * Normalized parameter factors (0..1) relative to aircraft class bounds so visual geometry
 * clearly morphs as the player tweaks any parameter.
 */
function normParam(classId: AircraftClassId, key: keyof DesignParams, value: number): number {
  const b = AIRCRAFT_CLASSES[classId].bounds[key];
  return clamp((value - b.min) / Math.max(1e-5, b.max - b.min), 0, 1);
}

export interface SideAircraftDrawOpts {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  scale: number;
  pitchRad: number;
  classId: AircraftClassId;
  params: DesignParams;
  metrics: AeroMetrics;
  throttleNorm: number;
  pitchCmd: number;
  propAngle: number;
  gearCompression: number;
  showGear: boolean;
  showVectors?: boolean;
  alphaRad?: number;
  time?: number;
}

/**
 * Draws the cartoon-cyberpunk Tactical Cyber-Vector aircraft in side/semi-3/4 flight profile.
 * Visually reflects wingspan, wing area, wing sweep, tail area, tail arm, CG, engine power, and class.
 */
export function drawFlightAircraft(opts: SideAircraftDrawOpts): void {
  const {
    ctx,
    x,
    y,
    scale,
    pitchRad,
    classId,
    params,
    throttleNorm,
    pitchCmd,
    propAngle,
    gearCompression,
    showGear,
    showVectors = false,
    alphaRad = 0,
    time = 0,
  } = opts;

  const spec = AIRCRAFT_CLASSES[classId];
  const nSpan = normParam(classId, 'wingspan', params.wingspan);
  const nArea = normParam(classId, 'wingArea', params.wingArea);
  const nSweep = normParam(classId, 'wingSweep', params.wingSweep);
  const nTailArea = normParam(classId, 'tailArea', params.tailArea);
  const nTailArm = normParam(classId, 'tailArm', params.tailArm);
  const nPower = normParam(classId, 'enginePower', params.enginePower);
  const nCamber = normParam(classId, 'airfoilCamber', params.airfoilCamber);

  const isJet = spec.propulsion === 'turbofan';
  const isWide = classId === 'hx200';
  const isRegional = classId === 'vt12' || classId === 'nx70';

  const noseX = isWide ? 62 : isRegional ? 54 : 46;
  const tailBoomX = -(36 + nTailArm * 30 + (isWide ? 14 : isRegional ? 6 : 0));
  const fuseH = isWide ? 24 : isRegional ? 19 : 16;
  const tailH = 22 + nTailArea * 20;
  const tailChord = 14 + nTailArea * 12;
  const wingChord = 22 + nArea * 18;
  const wingSpanVis = 22 + nSpan * 24;
  const sweepShift = nSweep * 22;
  const engineScale = 0.8 + nPower * 0.45;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.rotate(-pitchRad); // canvas Y is down, positive pitch is nose up

  // 1. Subtle holographic airflow ribbons behind wing & tail
  if (throttleNorm > 0.08 || !showGear) {
    ctx.save();
    const flowAlpha = clamp(0.18 + throttleNorm * 0.35, 0.15, 0.52);
    ctx.strokeStyle = `rgba(38, 232, 255, ${flowAlpha})`;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const yOff = -14 + i * 13;
      ctx.beginPath();
      const startX = -10 - i * 8;
      ctx.moveTo(startX, yOff);
      for (let s = 1; s <= 5; s++) {
        const px = startX - s * 22;
        const py = yOff + Math.sin(time * 9 - s * 0.9 + i) * (2.5 + Math.abs(alphaRad) * 14);
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Far Wing (background perspective wing for cartoon 2.5D depth like Option B!)
  ctx.save();
  ctx.fillStyle = HULL_SHADOW;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(10, -fuseH * 0.35);
  ctx.lineTo(10 - sweepShift * 0.8 - wingSpanVis * 0.3, -fuseH * 0.35 - wingSpanVis * 0.55);
  ctx.lineTo(10 - sweepShift * 0.8 - wingSpanVis * 0.3 - wingChord * 0.55, -fuseH * 0.35 - wingSpanVis * 0.52);
  ctx.lineTo(10 - wingChord * 0.85, -fuseH * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Lime wingtip accent on far wing
  ctx.fillStyle = LIME;
  ctx.beginPath();
  ctx.arc(10 - sweepShift * 0.8 - wingSpanVis * 0.3 - 4, -fuseH * 0.35 - wingSpanVis * 0.53, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 3. Landing Gear (retracted cleanly in cruise, visible near ground/runway)
  if (showGear) {
    const comp = gearCompression * 5;
    ctx.save();
    ctx.strokeStyle = '#9bb5cf';
    ctx.lineWidth = 3;
    // Nose gear
    ctx.beginPath();
    ctx.moveTo(noseX - 18, fuseH * 0.55);
    ctx.lineTo(noseX - 16, fuseH * 0.55 + 14 - comp);
    ctx.stroke();
    // Main gear
    ctx.beginPath();
    ctx.moveTo(-6, fuseH * 0.6);
    ctx.lineTo(-8, fuseH * 0.6 + 15 - comp);
    ctx.stroke();
    // Wheels
    ctx.fillStyle = '#182436';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(noseX - 16, fuseH * 0.55 + 16 - comp, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-8, fuseH * 0.6 + 17 - comp, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 4. Vertical Tail & T-Tail Horizontal Stabilizer (scales directly with tailArea & tailArm!)
  ctx.save();
  ctx.fillStyle = '#2d4563';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(tailBoomX + tailChord * 0.65, -fuseH * 0.3);
  ctx.lineTo(tailBoomX - tailChord * 0.35, -fuseH * 0.3 - tailH);
  ctx.lineTo(tailBoomX - tailChord * 1.05, -fuseH * 0.3 - tailH);
  ctx.lineTo(tailBoomX - tailChord * 0.35, fuseH * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Neon lime stripe on vertical tail (matches Option B!)
  ctx.strokeStyle = spec.secondaryColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(tailBoomX + tailChord * 0.25, -fuseH * 0.35);
  ctx.lineTo(tailBoomX - tailChord * 0.5, -fuseH * 0.3 - tailH + 5);
  ctx.stroke();

  // T-tail horizontal stabilizer + animated elevator deflection!
  const stabX = tailBoomX - tailChord * 0.72;
  const stabY = -fuseH * 0.3 - tailH + 2;
  ctx.save();
  ctx.translate(stabX, stabY);
  ctx.rotate(pitchCmd * 0.28); // visual elevator deflection!
  ctx.fillStyle = HULL_LIGHT;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 10 + nTailArea * 11, 3.8, -0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Elevator neon trailing edge
  ctx.strokeStyle = CYAN;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-(8 + nTailArea * 9), 0);
  ctx.lineTo(-(2 + nTailArea * 3), 0);
  ctx.stroke();
  ctx.restore();

  // Red/coral beacon light on tail top
  ctx.fillStyle = CORAL;
  ctx.beginPath();
  ctx.arc(tailBoomX - tailChord * 0.65, -fuseH * 0.3 - tailH - 2, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 5. Fuselage Body (cartoon inked silhouette + shaded belly + coral nose + cyan neon stripe!)
  ctx.save();
  const fuseGrad = ctx.createLinearGradient(0, -fuseH, 0, fuseH);
  fuseGrad.addColorStop(0, HULL_LIGHT);
  fuseGrad.addColorStop(0.58, HULL_MID);
  fuseGrad.addColorStop(1, '#3b5777');

  ctx.fillStyle = fuseGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(noseX, 2);
  ctx.quadraticCurveTo(noseX - 4, -fuseH * 0.95, noseX - 24, -fuseH * 0.95);
  ctx.lineTo(-10, -fuseH * 0.88);
  ctx.lineTo(tailBoomX + 6, -fuseH * 0.36);
  ctx.lineTo(tailBoomX - 4, fuseH * 0.14);
  ctx.lineTo(-14, fuseH * 0.72);
  ctx.lineTo(noseX - 26, fuseH * 0.72);
  ctx.quadraticCurveTo(noseX - 4, fuseH * 0.68, noseX, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Signature Option-B Coral Pink Nose Cone
  ctx.fillStyle = CORAL;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(noseX, 2);
  ctx.quadraticCurveTo(noseX - 3, -fuseH * 0.45, noseX - 11, -fuseH * 0.48);
  ctx.lineTo(noseX - 12, fuseH * 0.46);
  ctx.quadraticCurveTo(noseX - 3, fuseH * 0.45, noseX, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cockpit Windshield (cyber-cartoon angled glass)
  ctx.fillStyle = COCKPIT_DARK;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(noseX - 13, -fuseH * 0.32);
  ctx.lineTo(noseX - 21, -fuseH * 0.82);
  ctx.lineTo(noseX - 33, -fuseH * 0.78);
  ctx.lineTo(noseX - 31, -fuseH * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Windshield cyan reflection
  ctx.strokeStyle = COCKPIT_GLINT;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(noseX - 20, -fuseH * 0.74);
  ctx.lineTo(noseX - 16, -fuseH * 0.40);
  ctx.stroke();

  // Passenger cabin windows
  const winCount = isWide ? 8 : isRegional ? 6 : 4;
  ctx.fillStyle = '#183757';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < winCount; i++) {
    const wx = noseX - 40 - i * 8.5;
    if (wx < tailBoomX + 24) break;
    ctx.beginPath();
    ctx.roundRect(wx, -fuseH * 0.36, 5.2, 6.2, 2);
    ctx.fill();
    ctx.stroke();
    // Warm cabin glow inside window
    ctx.fillStyle = 'rgba(157, 255, 71, 0.32)';
    ctx.fillRect(wx + 1, -fuseH * 0.32, 3.2, 2.2);
    ctx.fillStyle = '#183757';
  }

  // Signature Glowing Cyan + Lime Fuselage Stripe
  ctx.strokeStyle = spec.accentColor;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(noseX - 11, fuseH * 0.25);
  ctx.lineTo(-14, fuseH * 0.25);
  ctx.lineTo(tailBoomX + 6, -fuseH * 0.08);
  ctx.stroke();

  // Belly cargo/landing pod
  ctx.fillStyle = '#2d4664';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(2, fuseH * 0.68, 18, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 6. Engine Nacelle & Propulsion (Twin-Prop Spinning Disc OR Glowing Cyber-Turbofan!)
  ctx.save();
  const engX = isJet ? 2 : 12;
  const engY = isJet ? fuseH * 0.35 : -fuseH * 0.12;

  if (isJet) {
    // Turbofan exhaust plume
    if (throttleNorm > 0.06) {
      const plumeLen = (18 + throttleNorm * 46) * engineScale;
      const plumeGrad = ctx.createLinearGradient(engX - 10, engY, engX - 10 - plumeLen, engY);
      plumeGrad.addColorStop(0, 'rgba(255, 77, 121, 0.92)');
      plumeGrad.addColorStop(0.45, 'rgba(38, 232, 255, 0.65)');
      plumeGrad.addColorStop(1, 'rgba(38, 232, 255, 0)');
      ctx.fillStyle = plumeGrad;
      ctx.beginPath();
      ctx.moveTo(engX - 10, engY - 4.5 * engineScale);
      ctx.lineTo(engX - 10 - plumeLen, engY + Math.sin(time * 40) * 1.5);
      ctx.lineTo(engX - 10, engY + 4.5 * engineScale);
      ctx.closePath();
      ctx.fill();
    }
    // Turbofan pod
    ctx.fillStyle = '#253d59';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(engX - 13 * engineScale, engY - 6 * engineScale, 25 * engineScale, 12 * engineScale, 5);
    ctx.fill();
    ctx.stroke();
    // Glowing intake ring
    ctx.strokeStyle = spec.accentColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(engX + 10 * engineScale, engY - 4.5 * engineScale);
    ctx.lineTo(engX + 10 * engineScale, engY + 4.5 * engineScale);
    ctx.stroke();
  } else {
    // Turboprop nacelle
    ctx.fillStyle = '#334d6c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.roundRect(engX - 12 * engineScale, engY - 5.5 * engineScale, 22 * engineScale, 11 * engineScale, 4);
    ctx.fill();
    ctx.stroke();
    // Spinner cone
    ctx.fillStyle = CORAL;
    ctx.beginPath();
    ctx.moveTo(engX + 10 * engineScale, engY - 4 * engineScale);
    ctx.lineTo(engX + 16 * engineScale, engY);
    ctx.lineTo(engX + 10 * engineScale, engY + 4 * engineScale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Spinning propeller blur + blades
    const propR = 14 * engineScale;
    ctx.strokeStyle = `rgba(210, 245, 255, ${0.28 + throttleNorm * 0.35})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(engX + 13 * engineScale, engY, 2.8, propR, 0, 0, Math.PI * 2);
    ctx.stroke();
    // Blade flashes
    const bOff = Math.sin(propAngle) * propR;
    ctx.strokeStyle = '#eef8ff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(engX + 13 * engineScale, engY - bOff);
    ctx.lineTo(engX + 13 * engineScale, engY + bOff);
    ctx.stroke();
  }
  ctx.restore();

  // 7. Near Wing (scales visually with wingspan, wingArea, wingSweep, and airfoilCamber!)
  ctx.save();
  const camberThick = 3.2 + nCamber * 4.5;
  ctx.fillStyle = HULL_LIGHT;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(14, -fuseH * 0.25);
  ctx.lineTo(14 - sweepShift - wingSpanVis * 0.42, -fuseH * 0.25 + wingSpanVis * 0.42);
  ctx.lineTo(
    14 - sweepShift - wingSpanVis * 0.42 - wingChord * 0.65,
    -fuseH * 0.25 + wingSpanVis * 0.42 + camberThick * 0.55
  );
  ctx.lineTo(14 - wingChord, -fuseH * 0.25 + camberThick);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Neon lime wingtip cap
  ctx.fillStyle = LIME;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  const tipX = 14 - sweepShift - wingSpanVis * 0.42;
  const tipY = -fuseH * 0.25 + wingSpanVis * 0.42;
  ctx.beginPath();
  ctx.ellipse(tipX - 3, tipY + 1, 5.5, 2.6, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 8. Optional Live Holographic Aerodynamic Vectors & CG Marker during Flight
  if (showVectors) {
    const cgVisX = 12 - params.cgPos * wingChord * 1.4;
    ctx.save();
    // CG Crosshair
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cgVisX, 0, 5.5, 0, Math.PI * 2);
    ctx.moveTo(cgVisX - 8, 0);
    ctx.lineTo(cgVisX + 8, 0);
    ctx.moveTo(cgVisX, -8);
    ctx.lineTo(cgVisX, 8);
    ctx.stroke();

    // Pitch arc ahead of nose
    ctx.strokeStyle = 'rgba(38, 232, 255, 0.55)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, noseX + 18, -0.45, 0.45);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export interface BlueprintAircraftOpts {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  classId: AircraftClassId;
  params: DesignParams;
  metrics: AeroMetrics;
  viewMode: 'blueprint34' | 'top' | 'side';
  highlightParam: keyof DesignParams | null;
  time: number;
  pitchPulseRad?: number;
}

/**
 * Draws the interactive Tactical Cyber-Vector Hangar Blueprint Aircraft with live glowing
 * dimension callouts (Wingspan, Wing Area, Wing Sweep, Tail Area, Tail Arm, CG Crosshair vs Neutral Point).
 */
export function drawHangarBlueprintAircraft(opts: BlueprintAircraftOpts): void {
  const {
    ctx,
    width,
    height,
    classId,
    params,
    metrics,
    viewMode,
    highlightParam,
    time,
    pitchPulseRad = 0,
  } = opts;
  const spec = AIRCRAFT_CLASSES[classId];

  const nSpan = normParam(classId, 'wingspan', params.wingspan);
  const nArea = normParam(classId, 'wingArea', params.wingArea);
  const nSweep = normParam(classId, 'wingSweep', params.wingSweep);
  const nTailArea = normParam(classId, 'tailArea', params.tailArea);
  const nTailArm = normParam(classId, 'tailArm', params.tailArm);
  const nPower = normParam(classId, 'enginePower', params.enginePower);
  const nCamber = normParam(classId, 'airfoilCamber', params.airfoilCamber);

  ctx.clearRect(0, 0, width, height);

  // 1. Atmospheric Hangar Backdrop + Glowing Perspective Blueprint Floor Grid (Option B!)
  const bgGrad = ctx.createRadialGradient(width * 0.5, height * 0.45, 20, width * 0.5, height * 0.5, width * 0.72);
  bgGrad.addColorStop(0, '#122b46');
  bgGrad.addColorStop(0.55, '#0a1829');
  bgGrad.addColorStop(1, '#060e1a');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle hangar rafters / gantry silhouette at top
  ctx.save();
  ctx.strokeStyle = 'rgba(38, 232, 255, 0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 36);
  ctx.lineTo(width, 36);
  for (let gx = 40; gx < width; gx += 72) {
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx + 36, 36);
    ctx.lineTo(gx + 72, 0);
  }
  ctx.stroke();
  ctx.restore();

  // Isometric Holographic Cyan Floor Grid
  ctx.save();
  const cx = width * 0.5;
  const cy = height * 0.54;
  ctx.strokeStyle = 'rgba(38, 232, 255, 0.16)';
  ctx.lineWidth = 1;
  const gridCols = 11;
  const gridStep = Math.min(width, height) * 0.068;
  for (let i = -gridCols; i <= gridCols; i++) {
    ctx.beginPath();
    ctx.moveTo(cx + i * gridStep - gridCols * gridStep * 0.7, cy + i * gridStep * 0.36 + gridCols * gridStep * 0.25);
    ctx.lineTo(cx + i * gridStep + gridCols * gridStep * 0.7, cy + i * gridStep * 0.36 - gridCols * gridStep * 0.25);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + i * gridStep - gridCols * gridStep * 0.7, cy - i * gridStep * 0.36 - gridCols * gridStep * 0.25);
    ctx.lineTo(cx + i * gridStep + gridCols * gridStep * 0.7, cy - i * gridStep * 0.36 + gridCols * gridStep * 0.25);
    ctx.stroke();
  }

  // Holographic floor beacon lights (Option B green/cyan deck lights)
  const beaconPoints = [
    [cx - 190, cy + 85],
    [cx + 190, cy + 75],
    [cx, cy + 125],
    [cx - 165, cy - 60],
    [cx + 175, cy - 55],
  ];
  for (const [bx, by] of beaconPoints) {
    const g = ctx.createRadialGradient(bx, by, 1, bx, by, 22);
    g.addColorStop(0, 'rgba(157, 255, 71, 0.55)');
    g.addColorStop(1, 'rgba(157, 255, 71, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, 22, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const hoverY = Math.sin(time * 2.1) * 3.5;

  if (viewMode === 'side') {
    // Crisp side-profile engineering view with live 2nd-order pitch pulse!
    const scale = Math.min(width / 290, height / 195);
    drawFlightAircraft({
      ctx,
      x: cx + 10,
      y: cy + hoverY,
      scale,
      pitchRad: pitchPulseRad,
      classId,
      params,
      metrics,
      throttleNorm: 0.28,
      pitchCmd: clamp(pitchPulseRad * 2.5, -1, 1),
      propAngle: time * 16,
      gearCompression: 0.2,
      showGear: true,
      showVectors: false,
      time,
    });

    // Side callouts: Tail Arm & CG vs NP
    const armLenPx = (36 + nTailArm * 30) * scale;
    const cgX = cx + 10 + (12 - params.cgPos * (22 + nArea * 18) * 1.35) * scale;
    const npX = cx + 10 + (12 - metrics.neutralPoint * (22 + nArea * 18) * 1.35) * scale;

    drawDimensionBracket(
      ctx,
      cx + 10 - armLenPx,
      cy + 62 * scale,
      cx + 10,
      cy + 62 * scale,
      `TAIL ARM: ${params.tailArm.toFixed(1)}m`,
      highlightParam === 'tailArm' ? LIME : CYAN
    );
    drawCgAndNpMarkers(ctx, cgX, cy + hoverY, npX, cy + hoverY, metrics.staticMargin, highlightParam === 'cgPos');
    return;
  }

  // TOP OR 3/4 ISOMETRIC BLUEPRINT VIEW (Shows wingspan, wing area, wing sweep, tail area, tail arm & CG!)
  const isoTilt = viewMode === 'blueprint34' ? 0.62 : 1.0;
  const isoAngle = (viewMode === 'blueprint34' ? -0.34 : 0) - pitchPulseRad * 0.65;
  const scale = Math.min(width, height) / 365;

  ctx.save();
  ctx.translate(cx, cy - 8 + hoverY);
  ctx.scale(scale, scale);

  // Subtle cast shadow on floor grid
  ctx.save();
  ctx.translate(0, 56);
  ctx.scale(1, 0.38);
  ctx.fillStyle = 'rgba(4, 10, 18, 0.55)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 130, 85, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.scale(1, isoTilt);
  ctx.rotate(isoAngle);

  const isJet = spec.propulsion === 'turbofan';
  const isWide = classId === 'hx200';
  const fuseFront = isWide ? 115 : 98;
  const fuseBack = -(58 + nTailArm * 56);
  const fuseHalfW = isWide ? 22 : classId === 'nx70' ? 17 : 14;

  const halfSpan = 88 + nSpan * 82;
  const rootChord = 34 + nArea * 34;
  const tipChord = rootChord * (0.68 - nSweep * 0.22);
  const sweepBack = nSweep * 64;
  const wingLeadX = 24;

  const tailHalfSpan = 30 + nTailArea * 36;
  const tailChord = 18 + nTailArea * 18;
  const tailLeadX = fuseBack + tailChord * 0.7;

  // Draw Left & Right Main Wings
  const wingHighlight =
    highlightParam === 'wingspan' ||
    highlightParam === 'wingArea' ||
    highlightParam === 'wingSweep' ||
    highlightParam === 'airfoilCamber';

  for (const side of [-1, 1]) {
    ctx.save();
    const wGrad = ctx.createLinearGradient(0, 0, 0, side * halfSpan);
    wGrad.addColorStop(0, HULL_LIGHT);
    wGrad.addColorStop(0.75, HULL_MID);
    wGrad.addColorStop(1, '#92b2d3');
    ctx.fillStyle = wGrad;
    ctx.strokeStyle = wingHighlight ? LIME : INK;
    ctx.lineWidth = wingHighlight ? 3.2 : 2.6;

    ctx.beginPath();
    ctx.moveTo(wingLeadX, side * (fuseHalfW * 0.72));
    ctx.lineTo(wingLeadX - sweepBack, side * halfSpan);
    ctx.lineTo(wingLeadX - sweepBack - tipChord, side * halfSpan);
    ctx.lineTo(wingLeadX - rootChord, side * (fuseHalfW * 0.78));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Camber / flap line detail
    ctx.strokeStyle = highlightParam === 'airfoilCamber' ? LIME : 'rgba(38, 232, 255, 0.55)';
    ctx.lineWidth = 1.6 + nCamber * 1.4;
    ctx.beginPath();
    ctx.moveTo(wingLeadX - rootChord * 0.72, side * (fuseHalfW + 6));
    ctx.lineTo(wingLeadX - sweepBack - tipChord * 0.72, side * (halfSpan - 12));
    ctx.stroke();

    // Glowing lime/coral wingtip caps
    ctx.fillStyle = side === 1 ? LIME : CYAN;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(wingLeadX - sweepBack - tipChord, side * (halfSpan - 5), tipChord, 8 * side, 3);
    ctx.fill();
    ctx.stroke();

    // Engine nacelles on wings
    const engSpanY = side * (fuseHalfW + 28 + nSpan * 12);
    const engLen = 28 + nPower * 16;
    const engRad = 7.5 + nPower * 5;
    const engX = wingLeadX - sweepBack * 0.25 + (isJet ? 4 : 10);

    ctx.fillStyle = '#253d59';
    ctx.strokeStyle = highlightParam === 'enginePower' ? LIME : INK;
    ctx.lineWidth = highlightParam === 'enginePower' ? 3 : 2.2;
    ctx.beginPath();
    ctx.roundRect(engX - engLen * 0.55, engSpanY - engRad, engLen, engRad * 2, 5);
    ctx.fill();
    ctx.stroke();

    if (isJet) {
      // Glowing turbofan ring & exhaust glow
      ctx.strokeStyle = CORAL;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(engX + engLen * 0.42, engSpanY - engRad + 2);
      ctx.lineTo(engX + engLen * 0.42, engSpanY + engRad - 2);
      ctx.stroke();
    } else {
      // Spinning twin propeller disc
      ctx.strokeStyle = 'rgba(180, 245, 255, 0.75)';
      ctx.lineWidth = 2.6;
      const pSpan = 16 + nPower * 8;
      ctx.beginPath();
      ctx.moveTo(engX + engLen * 0.55, engSpanY - pSpan);
      ctx.lineTo(engX + engLen * 0.55, engSpanY + pSpan);
      ctx.stroke();
      ctx.fillStyle = CORAL;
      ctx.beginPath();
      ctx.arc(engX + engLen * 0.55, engSpanY, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Draw Tailplane (Horizontal Stabilizer)
  const tailHighlight = highlightParam === 'tailArea' || highlightParam === 'tailArm';
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.fillStyle = HULL_MID;
    ctx.strokeStyle = tailHighlight ? LIME : INK;
    ctx.lineWidth = tailHighlight ? 3.2 : 2.4;
    ctx.beginPath();
    ctx.moveTo(tailLeadX, side * 4);
    ctx.lineTo(tailLeadX - 10, side * tailHalfSpan);
    ctx.lineTo(tailLeadX - 10 - tailChord * 0.72, side * tailHalfSpan);
    ctx.lineTo(tailLeadX - tailChord, side * 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cyan elevator trim line
    ctx.strokeStyle = CYAN;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(tailLeadX - tailChord * 0.74, side * 7);
    ctx.lineTo(tailLeadX - 10 - tailChord * 0.52, side * (tailHalfSpan - 4));
    ctx.stroke();
    ctx.restore();
  }

  // Draw Fuselage (top/3-4 sculpted body)
  ctx.save();
  const fGrad = ctx.createLinearGradient(0, -fuseHalfW, 0, fuseHalfW);
  fGrad.addColorStop(0, HULL_LIGHT);
  fGrad.addColorStop(0.5, '#d5e5f6');
  fGrad.addColorStop(1, HULL_SHADOW);
  ctx.fillStyle = fGrad;
  ctx.strokeStyle = highlightParam === 'tailArm' ? LIME : INK;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(fuseFront, 0);
  ctx.quadraticCurveTo(fuseFront - 6, -fuseHalfW, fuseFront - 36, -fuseHalfW);
  ctx.lineTo(-22, -fuseHalfW * 0.94);
  ctx.lineTo(fuseBack, -fuseHalfW * 0.34);
  ctx.lineTo(fuseBack - 10, 0);
  ctx.lineTo(fuseBack, fuseHalfW * 0.34);
  ctx.lineTo(-22, fuseHalfW * 0.94);
  ctx.lineTo(fuseFront - 36, fuseHalfW);
  ctx.quadraticCurveTo(fuseFront - 6, fuseHalfW, fuseFront, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Coral nose tip
  ctx.fillStyle = CORAL;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(fuseFront, 0);
  ctx.quadraticCurveTo(fuseFront - 4, -fuseHalfW * 0.6, fuseFront - 16, -fuseHalfW * 0.65);
  ctx.lineTo(fuseFront - 16, fuseHalfW * 0.65);
  ctx.quadraticCurveTo(fuseFront - 4, fuseHalfW * 0.6, fuseFront, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cockpit wrap-around glass
  ctx.fillStyle = COCKPIT_DARK;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(fuseFront - 20, 0);
  ctx.quadraticCurveTo(fuseFront - 24, -fuseHalfW * 0.78, fuseFront - 38, -fuseHalfW * 0.78);
  ctx.lineTo(fuseFront - 44, -fuseHalfW * 0.48);
  ctx.quadraticCurveTo(fuseFront - 36, 0, fuseFront - 44, fuseHalfW * 0.48);
  ctx.lineTo(fuseFront - 38, fuseHalfW * 0.78);
  ctx.quadraticCurveTo(fuseFront - 24, fuseHalfW * 0.78, fuseFront - 20, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Center neon spine stripe & vertical fin dorsal ridge
  ctx.strokeStyle = spec.accentColor;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(fuseFront - 46, 0);
  ctx.lineTo(fuseBack + 12, 0);
  ctx.stroke();

  ctx.fillStyle = '#2d4563';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(fuseBack - 4, -3.5, tailChord + 16, 7, 3);
  ctx.fill();
  ctx.stroke();

  // CG Crosshair and Neutral Point (NP) marker directly on aircraft centerline!
  const cgLocalX = wingLeadX - params.cgPos * rootChord;
  const npLocalX = wingLeadX - metrics.neutralPoint * rootChord;
  drawCgAndNpMarkers(ctx, cgLocalX, 0, npLocalX, 0, metrics.staticMargin, highlightParam === 'cgPos');

  ctx.restore(); // end rotated blueprint plane
  ctx.restore(); // end scale

  // 2. Crisp Screen-Space Holographic Engineering Callout Annotations (like Option B Hangar!)
  ctx.save();
  const s = scale;
  const smPct = (metrics.staticMargin * 100).toFixed(1);
  const cgColor =
    metrics.staticMargin <= 0.03 ? CORAL : metrics.staticMargin >= 0.10 && metrics.staticMargin <= 0.24 ? LIME : '#ffc845';

  if (width < 460) {
    // Compact non-overlapping 4-corner layout for mobile portrait blueprint canvas
    drawCalloutTag(
      ctx,
      width * 0.24,
      height - 46,
      `SPAN ${params.wingspan.toFixed(1)}m • ${params.wingArea.toFixed(0)}m²`,
      highlightParam === 'wingspan' || highlightParam === 'wingArea' ? LIME : CYAN
    );
    drawCalloutTag(
      ctx,
      width * 0.78,
      height - 46,
      `TAIL ${params.tailArea.toFixed(1)}m² • ${params.tailArm.toFixed(1)}m`,
      highlightParam === 'tailArea' || highlightParam === 'tailArm' ? LIME : CYAN
    );
    drawCalloutTag(
      ctx,
      width * 0.5,
      height - 18,
      `CG ${(params.cgPos * 100).toFixed(1)}% • SM ${smPct}% • ${metrics.wingShapeLabel}`,
      cgColor
    );
  } else {
    // Wingspan callout
    drawCalloutTag(
      ctx,
      cx + 42 * s,
      cy - (halfSpan * isoTilt * 0.72 + 16) * s,
      `WINGSPAN: ${params.wingspan.toFixed(1)}m`,
      highlightParam === 'wingspan' ? LIME : CYAN
    );
    // Wing Area & Shape callout
    drawCalloutTag(
      ctx,
      cx - 122 * s,
      cy - (halfSpan * isoTilt * 0.45 + 18) * s,
      `WING: ${params.wingArea.toFixed(1)}m² • ${metrics.wingShapeLabel}`,
      highlightParam === 'wingArea' || highlightParam === 'wingSweep' ? LIME : CYAN
    );
    // Tail Area callout
    drawCalloutTag(
      ctx,
      cx - 125 * s,
      cy + (tailHalfSpan * isoTilt * 0.78 + 30) * s,
      `TAIL AREA: ${params.tailArea.toFixed(1)}m²`,
      highlightParam === 'tailArea' ? LIME : CYAN
    );
    // Tail Arm callout
    drawCalloutTag(
      ctx,
      cx + 28 * s,
      cy + 78 * s,
      `TAIL ARM: ${params.tailArm.toFixed(1)}m`,
      highlightParam === 'tailArm' ? LIME : CYAN
    );
    // CG Static Margin callout
    drawCalloutTag(
      ctx,
      cx + 95 * s,
      cy + 24 * s,
      `CG ${(params.cgPos * 100).toFixed(1)}% • SM ${smPct}%`,
      cgColor
    );
  }
  ctx.restore();
}

function drawCgAndNpMarkers(
  ctx: CanvasRenderingContext2D,
  cgX: number,
  cgY: number,
  npX: number,
  npY: number,
  staticMargin: number,
  highlighted: boolean
): void {
  // Neutral Point (NP) diamond
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 200, 69, 0.9)';
  ctx.fillStyle = 'rgba(255, 200, 69, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(npX, npY - 7);
  ctx.lineTo(npX + 7, npY);
  ctx.lineTo(npX, npY + 7);
  ctx.lineTo(npX - 7, npY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Line connecting CG and NP (Static Margin visual!)
  ctx.strokeStyle = staticMargin > 0.03 ? 'rgba(157, 255, 71, 0.85)' : 'rgba(255, 77, 121, 0.95)';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cgX, cgY);
  ctx.lineTo(npX, npY);
  ctx.stroke();
  ctx.setLineDash([]);

  // Classic Aviation CG Crosshair (black/cyan quadrant circle)
  const r = highlighted ? 12 : 9.5;
  ctx.fillStyle = highlighted ? LIME : CYAN;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cgX, cgY, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.moveTo(cgX, cgY);
  ctx.arc(cgX, cgY, r, 0, Math.PI / 2);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cgX, cgY);
  ctx.arc(cgX, cgY, r, Math.PI, (Math.PI * 3) / 2);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = highlighted ? LIME : CYAN;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cgX - r - 6, cgY);
  ctx.lineTo(cgX + r + 6, cgY);
  ctx.moveTo(cgX, cgY - r - 6);
  ctx.lineTo(cgX, cgY + r + 6);
  ctx.stroke();
  ctx.restore();
}

function drawDimensionBracket(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  label: string,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x1, y1 - 6);
  ctx.lineTo(x1, y1 + 6);
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.moveTo(x2, y2 - 6);
  ctx.lineTo(x2, y2 + 6);
  ctx.stroke();
  drawCalloutTag(ctx, (x1 + x2) / 2, y1 + 18, label, color);
  ctx.restore();
}

function drawCalloutTag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string
): void {
  ctx.save();
  ctx.font = '700 11px "JetBrains Mono", monospace';
  const padX = 8;
  const w = ctx.measureText(text).width + padX * 2;
  const h = 20;
  // Clamp within logical canvas bounds (accounting for DPR transform)
  const t = ctx.getTransform();
  const logicalW = ctx.canvas.width / Math.max(1, t.a);
  const logicalH = ctx.canvas.height / Math.max(1, t.d);
  const cx = clamp(x, w / 2 + 10, Math.max(w / 2 + 10, logicalW - w / 2 - 10));
  const cy = clamp(y, 50, Math.max(50, logicalH - 18));

  ctx.fillStyle = 'rgba(7, 17, 30, 0.88)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}
