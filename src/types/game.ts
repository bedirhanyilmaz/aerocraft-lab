export type GameTab = 'map' | 'flight' | 'design' | 'fleet' | 'contracts' | 'admin' | 'editor';

export type ParamKey =
  | 'cgPos'
  | 'tailArea'
  | 'tailArm'
  | 'wingspan'
  | 'wingArea'
  | 'wingSweep'
  | 'airfoilCamber'
  | 'enginePower';

export type AircraftClassId = 'cx04' | 'vt12' | 'nx70' | 'hx200';

export interface DesignParams {
  wingspan: number;      // meters
  wingArea: number;      // m^2
  wingSweep: number;     // degrees (0 = straight, 12 = tapered, 24 = swept, 36 = cyber-delta)
  tailArea: number;      // m^2
  tailArm: number;       // meters (wing-to-tail distance)
  cgPos: number;         // fraction of MAC (0.14 - 0.44)
  airfoilCamber: number; // % camber (0 - 6)
  enginePower: number;   // kW equivalent
}

export interface ParamBound {
  min: number;
  max: number;
  step: number;
  unit: string;
  label: string;
  shortLabel: string;
  category: 'stability' | 'wing' | 'propulsion';
  description: string;
  unlockCost: number;
  rangeUpgradeCosts: [number, number]; // Tier 1->2, Tier 2->3
}

export interface ParamUnlockState {
  unlocked: boolean;
  tier: 1 | 2 | 3; // Tier 1 = limited tuning window around stock, Tier 2 = medium, Tier 3 = full bounds
}

export interface AircraftClassSpec {
  id: AircraftClassId;
  code: string;
  name: string;
  role: string;
  propulsion: 'turboprop' | 'turbofan';
  passengers: number;
  purchaseCost: number;
  baseFuselageMass: number; // kg
  baseInertiaIy: number;    // kg*m^2
  baseCd0: number;
  fuselageLength: number;   // visual reference m
  thrustPerKw: number;      // N per kW
  fuelCapacity: number;     // kg
  accentColor: string;
  secondaryColor: string;
  defaultParams: DesignParams;
  bounds: Record<ParamKey, { min: number; max: number; step: number }>;
}

export interface SecondOrderTF {
  name: string;
  symbol: string;
  inputLabel: string;
  outputLabel: string;
  gain: number;          // K (DC gain)
  wn: number;            // natural frequency rad/s
  zeta: number;          // damping ratio
  wd: number;            // damped frequency rad/s (0 if overdamped)
  poles: [ComplexNumber, ComplexNumber];
  overshootPct: number;  // %
  settlingTime: number;  // s (2% criterion)
  riseTime: number;      // s
  stable: boolean;
  status: 'OPTIMAL' | 'UNDERDAMPED' | 'OVERDAMPED' | 'UNSTABLE';
  // Numerator / Denominator coefficients: K * wn^2 / (s^2 + a1*s + a0)
  num: number;
  a1: number;
  a0: number;
}

export interface ComplexNumber {
  re: number;
  im: number;
}

export interface AeroMetrics {
  totalMass: number;       // kg
  wingMass: number;
  tailMass: number;
  engineMass: number;
  inertiaIy: number;       // kg*m^2
  aspectRatio: number;
  mac: number;             // mean aerodynamic chord (m)
  tailVolumeVh: number;
  oswaldE: number;
  clAlpha: number;
  cl0: number;
  clMax: number;
  cd0: number;
  trimDrag: number;
  ldMax: number;
  neutralPoint: number;    // fraction of MAC
  staticMargin: number;    // fraction of MAC
  stallSpeedMs: number;    // m/s
  stallSpeedKt: number;
  cruiseSpeedMs: number;
  cruiseSpeedKt: number;
  maxThrustN: number;
  thrustToWeight: number;
  wingLoading: number;     // kg/m^2
  fuelBurnKgPerMin: number;
  wingShapeLabel: 'STRAIGHT' | 'TAPERED' | 'SWEPT' | 'CYBER-DELTA';

  // Three explicit 2nd-order transfer functions
  shortPeriod: SecondOrderTF;
  phugoid: SecondOrderTF;
  propulsion: SecondOrderTF;

  // Composite gameplay optimization scores (0 - 100)
  handlingScore: number;
  efficiencyScore: number;
  speedScore: number;
  comfortScore: number;
  overallScore: number;
  stabilityLabel: 'OPTIMAL' | 'STABLE' | 'OSCILLATORY' | 'SLUGGISH' | 'CRITICAL';
}

export interface MissionRingDef {
  id: number;
  xOffsetM: number; // distance from departureRunwayEndX
  alt: number;
  radiusM: number;
  kind: 'cyan' | 'gold' | 'approach';
  baseCoins: number;
}

export interface MissionWindDef {
  xStartOffsetM: number; // distance from departureRunwayEndX
  xEndOffsetM: number;
  altMin: number;
  altMax: number;
  strength: number;
}

export interface MissionSpec {
  id: number;
  code: string;
  title: string;
  origin: string;
  destination: string;
  distanceM: number;
  targetAltMin: number;
  targetAltMax: number;
  runwayLengthM: number;
  windStrength: number;
  maxLandingSinkMs: number;
  baseReward: number;
  difficulty: 'TRAINING' | 'COMMUTER' | 'REGIONAL' | 'EXPRESS' | 'STRATOS';
  description: string;
  // Optional editor-placed map coordinates & custom course elements
  mapX?: number;
  mapY?: number;
  mapSector?: string;
  customRings?: MissionRingDef[];
  customWindBands?: MissionWindDef[];
  isCustom?: boolean;
}

export interface FlightResult {
  missionId: number;
  success: boolean;
  tutorialComplete: boolean;
  crashed: boolean;
  hardLanding: boolean;
  touchdownSinkMs: number;
  touchdownSpeedKt: number;
  touchdownPitchDeg: number;
  landingZone: 'PERFECT' | 'GOOD' | 'SAFE' | 'NONE';
  ringsCollected: number;
  ringsTotal: number;
  maxCombo: number;
  ringCoins: number;
  avgComfort: number;
  fuelRemainingPct: number;
  flightTimeSec: number;
  baseCoins: number;
  smoothLandingBonus: number;
  efficiencyBonus: number;
  comfortBonus: number;
  contractBonus: number;
  fleetIncome: number;
  totalCoins: number;
  grade: 'S' | 'A' | 'B' | 'C' | 'TEST';
  stars: 0 | 1 | 2 | 3;
  feedback: string;
}

export interface LevelRecord {
  bestGrade: 'S' | 'A' | 'B' | 'C' | 'TEST';
  bestStars: 0 | 1 | 2 | 3;
  bestRings: number;
  ringsTotal: number;
  bestSinkMs: number | null;
  clears: number;
}

export interface FleetUnit {
  id: string;
  callsign: string;
  classId: AircraftClassId;
  routeId: string;
  params: DesignParams;
  upgradeLevel: number;
  coinsPerMission: number;
  efficiencyScore: number;
  handlingScore: number;
}

export interface AirlineRoute {
  id: string;
  name: string;
  from: string;
  to: string;
  distanceKm: number;
  baseYield: number;
  minScore: number;
  demandTag: string;
}

export interface AviationContract {
  id: string;
  name: string;
  partner: string;
  description: string;
  signCost: number;
  requirementText: string;
  effectSummary: string;
  bonusType: 'flight_mult' | 'fleet_mult' | 'fuel_save' | 'comfort_mult' | 'speed_mult';
  bonusValue: number;
  minFleetSize?: number;
  minHandlingScore?: number;
  minEfficiencyScore?: number;
  minCompletedMissions?: number;
}

export interface AdminOverrides {
  unlockAllParams: boolean;
  dampingMultiplier: number; // default 1.0
  wnMultiplier: number;      // default 1.0
  windGustScale: number;     // default 1.0
  showPhysicsVectors: boolean;
}

export interface GameSaveState {
  version: string;
  airlineName: string;
  coins: number;
  airlineVaultCoins: number;
  totalCoinsEarned: number;
  completedMissions: number[];
  levelRecords: Record<number, LevelRecord>;
  customMissions: MissionSpec[]; // Full editable mission roster (built-in overrides + newly added levels)
  level1Completed: boolean;
  hangarUnlocked: boolean;
  selectedMissionId: number;
  activeClassId: AircraftClassId;
  ownedClasses: AircraftClassId[];
  designsByClass: Record<AircraftClassId, DesignParams>;
  paramUnlocks: Record<ParamKey, ParamUnlockState>;
  fleet: FleetUnit[];
  signedContracts: string[];
  flightsLogged: number;
  bestLandingSinkMs: number | null;
  adminOverrides: AdminOverrides;
}
