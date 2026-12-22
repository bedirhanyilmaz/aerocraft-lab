import {
  AircraftClassId,
  AircraftClassSpec,
  AirlineRoute,
  AviationContract,
  GameSaveState,
  MissionSpec,
  ParamBound,
  ParamKey,
  ParamUnlockState,
} from '../types/game';

export const GAME_VERSION = '1.0.1';

export const PARAM_ORDER: ParamKey[] = [
  'cgPos',
  'tailArea',
  'tailArm',
  'wingspan',
  'wingArea',
  'wingSweep',
  'airfoilCamber',
  'enginePower',
];

export const PARAM_META: Record<ParamKey, ParamBound> = {
  cgPos: {
    min: 0.14,
    max: 0.44,
    step: 0.005,
    unit: '% MAC',
    label: 'CG Position',
    shortLabel: 'CG POS',
    category: 'stability',
    description:
      'Center of Gravity along wing chord. Forward CG adds static stability; too aft causes wild pitch oscillation; too forward hurts flare authority.',
    unlockCost: 0,
    rangeUpgradeCosts: [350, 1100],
  },
  tailArea: {
    min: 1.8,
    max: 14.0,
    step: 0.1,
    unit: 'm²',
    label: 'Tail Area',
    shortLabel: 'TAIL AREA',
    category: 'stability',
    description:
      'Horizontal stabilizer surface area. Boosts pitch damping (ζ) and neutral point margin, but oversized tails add weight and drag.',
    unlockCost: 0,
    rangeUpgradeCosts: [400, 1250],
  },
  tailArm: {
    min: 3.4,
    max: 14.5,
    step: 0.1,
    unit: 'm',
    label: 'Wing-Tail Distance',
    shortLabel: 'TAIL ARM',
    category: 'stability',
    description:
      'Moment arm from wing to tailplane. Increases damping leverage squared, but lengthens fuselage boom mass and pitch inertia (Iy).',
    unlockCost: 550,
    rangeUpgradeCosts: [750, 1900],
  },
  wingspan: {
    min: 9.0,
    max: 34.0,
    step: 0.2,
    unit: 'm',
    label: 'Wingspan',
    shortLabel: 'WINGSPAN',
    category: 'wing',
    description:
      'Tip-to-tip span. Higher aspect ratio slashes induced drag and boosts L/D, but structural bending weight scales nonlinearly.',
    unlockCost: 700,
    rangeUpgradeCosts: [900, 2200],
  },
  wingArea: {
    min: 15.0,
    max: 95.0,
    step: 0.5,
    unit: 'm²',
    label: 'Wing Area',
    shortLabel: 'WING AREA',
    category: 'wing',
    description:
      'Total lifting surface. Larger area lowers stall and landing speeds, but increases parasite drag and slows cruise.',
    unlockCost: 850,
    rangeUpgradeCosts: [1050, 2400],
  },
  wingSweep: {
    min: 0,
    max: 36,
    step: 1,
    unit: '°',
    label: 'Wing Shape / Sweep',
    shortLabel: 'WING SHAPE',
    category: 'wing',
    description:
      'Transitions planform from Straight → Tapered → Swept → Cyber-Delta. Sweep improves high-speed cruise at the cost of low-speed lift slope.',
    unlockCost: 1100,
    rangeUpgradeCosts: [1300, 2800],
  },
  airfoilCamber: {
    min: 0.0,
    max: 6.0,
    step: 0.2,
    unit: '%',
    label: 'Airfoil Camber',
    shortLabel: 'CAMBER',
    category: 'wing',
    description:
      'Wing cross-section curvature. Raises CLmax for forgiving landings, but high camber adds zero-lift drag at cruise.',
    unlockCost: 1350,
    rangeUpgradeCosts: [1500, 3100],
  },
  enginePower: {
    min: 450,
    max: 9500,
    step: 50,
    unit: 'kW',
    label: 'Engine Output',
    shortLabel: 'PROPULSION',
    category: 'propulsion',
    description:
      'Propulsion output. Boosts climb and cruise speed, but excess powerplant mass and fuel burn hurt airline route profit.',
    unlockCost: 1600,
    rangeUpgradeCosts: [1800, 3600],
  },
};

export const AIRCRAFT_CLASSES: Record<AircraftClassId, AircraftClassSpec> = {
  cx04: {
    id: 'cx04',
    code: 'CX-04',
    name: 'Coast-Air CX-04',
    role: 'Twin-Prop Commuter (14 Pax)',
    propulsion: 'turboprop',
    passengers: 14,
    purchaseCost: 0,
    baseFuselageMass: 2150,
    baseInertiaIy: 7600,
    baseCd0: 0.025,
    fuselageLength: 11.4,
    thrustPerKw: 15.2,
    fuelCapacity: 680,
    accentColor: '#26e8ff',
    secondaryColor: '#9dff47',
    // Intentionally difficult stock tuning for Level 1:
    // Aft CG (0.315) + small tailArea (2.4 m²) + short tailArm (4.5 m) -> SM ~+5%, low zeta (~0.23) & bouncy pitch!
    defaultParams: {
      wingspan: 14.2,
      wingArea: 26.5,
      wingSweep: 4,
      tailArea: 2.4,
      tailArm: 4.5,
      cgPos: 0.315,
      airfoilCamber: 2.0,
      enginePower: 820,
    },
    bounds: {
      wingspan: { min: 10.0, max: 20.5, step: 0.2 },
      wingArea: { min: 17.0, max: 40.0, step: 0.5 },
      wingSweep: { min: 0, max: 30, step: 1 },
      tailArea: { min: 1.8, max: 7.2, step: 0.1 },
      tailArm: { min: 3.5, max: 8.4, step: 0.1 },
      cgPos: { min: 0.15, max: 0.43, step: 0.005 },
      airfoilCamber: { min: 0.0, max: 6.0, step: 0.2 },
      enginePower: { min: 520, max: 1450, step: 20 },
    },
  },
  vt12: {
    id: 'vt12',
    code: 'VT-12',
    name: 'Valkyrie VT-12',
    role: 'Cyber-Turboprop Regional (38 Pax)',
    propulsion: 'turboprop',
    passengers: 38,
    purchaseCost: 4800,
    baseFuselageMass: 5400,
    baseInertiaIy: 26500,
    baseCd0: 0.023,
    fuselageLength: 17.6,
    thrustPerKw: 14.6,
    fuelCapacity: 1550,
    accentColor: '#9dff47',
    secondaryColor: '#26e8ff',
    defaultParams: {
      wingspan: 21.0,
      wingArea: 46.0,
      wingSweep: 10,
      tailArea: 5.4,
      tailArm: 6.8,
      cgPos: 0.34,
      airfoilCamber: 2.4,
      enginePower: 2050,
    },
    bounds: {
      wingspan: { min: 15.0, max: 28.0, step: 0.2 },
      wingArea: { min: 30.0, max: 68.0, step: 0.5 },
      wingSweep: { min: 0, max: 32, step: 1 },
      tailArea: { min: 3.4, max: 11.2, step: 0.1 },
      tailArm: { min: 4.8, max: 11.2, step: 0.1 },
      cgPos: { min: 0.15, max: 0.43, step: 0.005 },
      airfoilCamber: { min: 0.0, max: 6.0, step: 0.2 },
      enginePower: { min: 1200, max: 3400, step: 40 },
    },
  },
  nx70: {
    id: 'nx70',
    code: 'NX-70',
    name: 'Stratos NX-70',
    role: 'Twin-Turbofan Neo-Jet (84 Pax)',
    propulsion: 'turbofan',
    passengers: 84,
    purchaseCost: 13500,
    baseFuselageMass: 12800,
    baseInertiaIy: 82000,
    baseCd0: 0.020,
    fuselageLength: 25.4,
    thrustPerKw: 13.8,
    fuelCapacity: 3800,
    accentColor: '#ff4d79',
    secondaryColor: '#26e8ff',
    defaultParams: {
      wingspan: 26.8,
      wingArea: 68.0,
      wingSweep: 24,
      tailArea: 8.6,
      tailArm: 9.8,
      cgPos: 0.31,
      airfoilCamber: 1.8,
      enginePower: 4800,
    },
    bounds: {
      wingspan: { min: 20.0, max: 35.0, step: 0.2 },
      wingArea: { min: 48.0, max: 98.0, step: 0.5 },
      wingSweep: { min: 6, max: 36, step: 1 },
      tailArea: { min: 5.2, max: 16.0, step: 0.2 },
      tailArm: { min: 7.2, max: 14.8, step: 0.1 },
      cgPos: { min: 0.15, max: 0.43, step: 0.005 },
      airfoilCamber: { min: 0.0, max: 5.5, step: 0.2 },
      enginePower: { min: 3200, max: 7600, step: 60 },
    },
  },
  hx200: {
    id: 'hx200',
    code: 'HX-200',
    name: 'Hyperion HX-200',
    role: 'Cyber-Widebody Airliner (180 Pax)',
    propulsion: 'turbofan',
    passengers: 180,
    purchaseCost: 34000,
    baseFuselageMass: 29500,
    baseInertiaIy: 245000,
    baseCd0: 0.0185,
    fuselageLength: 36.2,
    thrustPerKw: 13.4,
    fuelCapacity: 8200,
    accentColor: '#ffc845',
    secondaryColor: '#ff4d79',
    defaultParams: {
      wingspan: 36.4,
      wingArea: 118.0,
      wingSweep: 28,
      tailArea: 15.2,
      tailArm: 13.6,
      cgPos: 0.29,
      airfoilCamber: 1.6,
      enginePower: 10800,
    },
    bounds: {
      wingspan: { min: 28.0, max: 46.0, step: 0.2 },
      wingArea: { min: 85.0, max: 165.0, step: 1.0 },
      wingSweep: { min: 12, max: 36, step: 1 },
      tailArea: { min: 10.0, max: 25.0, step: 0.2 },
      tailArm: { min: 10.2, max: 19.5, step: 0.2 },
      cgPos: { min: 0.15, max: 0.43, step: 0.005 },
      airfoilCamber: { min: 0.0, max: 5.0, step: 0.2 },
      enginePower: { min: 7600, max: 15800, step: 100 },
    },
  },
};

export const AIRCRAFT_CLASS_ORDER: AircraftClassId[] = ['cx04', 'vt12', 'nx70', 'hx200'];

export const MISSIONS: MissionSpec[] = [
  {
    id: 1,
    code: 'LVL-01',
    title: 'Maiden Flight: Coastal Port 07',
    origin: 'Coastal Port 07',
    destination: 'Bay Deck Alpha',
    distanceM: 3400,
    targetAltMin: 210,
    targetAltMax: 430,
    runwayLengthM: 1250,
    windStrength: 0.25,
    maxLandingSinkMs: 4.5,
    baseReward: 750,
    difficulty: 'TRAINING',
    description:
      'Accelerate on the runway, rotate to climb into the cruise corridor, stabilize level flight, then descend and touch down. Warning: factory airframe has poor pitch damping!',
  },
  {
    id: 2,
    code: 'LVL-02',
    title: 'Stabilized Commuter Hop',
    origin: 'Coastal Port 07',
    destination: 'Neon Spire Strip',
    distanceM: 4400,
    targetAltMin: 280,
    targetAltMax: 520,
    runwayLengthM: 1150,
    windStrength: 0.45,
    maxLandingSinkMs: 3.6,
    baseReward: 1350,
    difficulty: 'COMMUTER',
    description:
      'Test your tuned CG and tail area on a real commuter hop with mild coastal cross-gusts. Smooth landings multiply passenger payout.',
  },
  {
    id: 3,
    code: 'LVL-03',
    title: 'Harbor Thermal Corridor',
    origin: 'Neon Spire Strip',
    destination: 'Kuroshio Skyport',
    distanceM: 5600,
    targetAltMin: 360,
    targetAltMax: 620,
    runwayLengthM: 1080,
    windStrength: 0.72,
    maxLandingSinkMs: 3.2,
    baseReward: 2400,
    difficulty: 'REGIONAL',
    description:
      'Higher altitude cruise with gusting thermals. Optimize wing aspect ratio and damping ratio ζ to maintain fuel economy and passenger comfort.',
  },
  {
    id: 4,
    code: 'LVL-04',
    title: 'Hyper-Sector Express',
    origin: 'Kuroshio Skyport',
    destination: 'Aether Deck 09',
    distanceM: 7000,
    targetAltMin: 440,
    targetAltMax: 740,
    runwayLengthM: 1020,
    windStrength: 0.95,
    maxLandingSinkMs: 2.9,
    baseReward: 4200,
    difficulty: 'EXPRESS',
    description:
      'Tight short-deck landing with strong turbulence. High cruise efficiency and crisp short-period control authority pay massive bonuses.',
  },
  {
    id: 5,
    code: 'LVL-05',
    title: 'Stratos Corporate Charter',
    origin: 'Aether Deck 09',
    destination: 'Citadel Orbital Port',
    distanceM: 8600,
    targetAltMin: 520,
    targetAltMax: 860,
    runwayLengthM: 980,
    windStrength: 1.15,
    maxLandingSinkMs: 2.6,
    baseReward: 7400,
    difficulty: 'STRATOS',
    description:
      'Flagship VIP airliner contract. Demands peak aerodynamic optimization, whisper-smooth 2nd-order damping, and precision flare control.',
  },
];

export const AIRLINE_ROUTES: AirlineRoute[] = [
  {
    id: 'coastal-shuttle',
    name: 'Coastal Port Loop',
    from: 'CP-07',
    to: 'BAY-A',
    distanceKm: 185,
    baseYield: 360,
    minScore: 30,
    demandTag: 'HIGH FREQ',
  },
  {
    id: 'neon-commuter',
    name: 'Neon Spire Commuter',
    from: 'CP-07',
    to: 'NSP-2',
    distanceKm: 420,
    baseYield: 720,
    minScore: 52,
    demandTag: 'BUSINESS',
  },
  {
    id: 'kuroshio-cargo',
    name: 'Kuroshio Tech Express',
    from: 'NSP-2',
    to: 'KRS-5',
    distanceKm: 790,
    baseYield: 1450,
    minScore: 68,
    demandTag: 'PRIORITY',
  },
  {
    id: 'citadel-vip',
    name: 'Citadel Stratosphere Line',
    from: 'AET-9',
    to: 'CTD-1',
    distanceKm: 1480,
    baseYield: 2900,
    minScore: 78,
    demandTag: 'LUXURY VIP',
  },
];

export const AVIATION_CONTRACTS: AviationContract[] = [
  {
    id: 'fuel-hedge',
    name: 'SynFuel Hedge Pact',
    partner: 'Helios Bio-Jet Corp',
    description: 'Bulk synthetic aviation fuel agreement cuts operating burn and boosts efficiency rewards.',
    signCost: 900,
    requirementText: 'Complete Level 1',
    effectSummary: '+20% Fuel Efficiency Bonus & -20% Burn',
    bonusType: 'fuel_save',
    bonusValue: 0.2,
    minCompletedMissions: 1,
  },
  {
    id: 'skyport-priority',
    name: 'Skyport Priority Slots',
    partner: 'Coastal Port 07 Authority',
    description: 'Dedicated neon-deck gate clearance increases direct flight mission payouts.',
    signCost: 1650,
    requirementText: 'Handling Score ≥ 62',
    effectSummary: '+25% Mission Coin Payout',
    bonusType: 'flight_mult',
    bonusValue: 0.25,
    minHandlingScore: 62,
  },
  {
    id: 'cyber-mail',
    name: 'Cyber-Mail Express Deal',
    partner: 'Kuroshio Logistics',
    description: 'High-priority encrypted data & parcel pouches carried in your underbelly bay.',
    signCost: 2600,
    requirementText: 'Efficiency Score ≥ 64',
    effectSummary: '+30% Speed & Fleet Route Revenue',
    bonusType: 'speed_mult',
    bonusValue: 0.3,
    minEfficiencyScore: 64,
  },
  {
    id: 'vip-comfort',
    name: 'Aether VIP Comfort Charter',
    partner: 'Neo-Executive Guild',
    description: 'Zero-porpoise stability guarantee for corporate executives. Rewards crisp 2nd-order damping!',
    signCost: 4200,
    requirementText: 'Handling Score ≥ 76 & 2+ Fleet Units',
    effectSummary: '+45% Comfort & Smooth Landing Payout',
    bonusType: 'comfort_mult',
    bonusValue: 0.45,
    minHandlingScore: 76,
    minFleetSize: 2,
  },
  {
    id: 'alliance-hub',
    name: 'Pacific Sky-Hub Alliance',
    partner: 'Trans-Cyber Aero Union',
    description: 'Code-share network that floods your entire fleet routes with premium ticket demand.',
    signCost: 8500,
    requirementText: '3+ Fleet Units & Efficiency ≥ 72',
    effectSummary: '+55% Passive Airline Fleet Yield',
    bonusType: 'fleet_mult',
    bonusValue: 0.55,
    minFleetSize: 3,
    minEfficiencyScore: 72,
  },
];

/**
 * Returns the currently tunable [min, max] sub-range for a parameter based on its unlock tier.
 * Tier 1 gives a constrained engineering tolerance window around the default value so the player
 * starts with a limited tweak allowance (matching the progressive unlock loop) and can upgrade
 * to Tier 2 and Tier 3 for full optimization freedom.
 */
export function getTunableRange(
  classId: AircraftClassId,
  key: ParamKey,
  tier: 1 | 2 | 3,
  unlockAll: boolean
): { min: number; max: number; fullMin: number; fullMax: number; step: number } {
  const spec = AIRCRAFT_CLASSES[classId];
  const full = spec.bounds[key];
  const def = spec.defaultParams[key];

  if (unlockAll || tier === 3) {
    return { min: full.min, max: full.max, fullMin: full.min, fullMax: full.max, step: full.step };
  }

  // Special starter-friendly Tier 1 windows for CG and Tail Area so player can immediately fix Level 1 instability!
  if (tier === 1) {
    if (key === 'cgPos') {
      // Stock is 0.375; allow shifting forward down to 0.255 (enough to stabilize nicely!)
      const min = Math.max(full.min, def - 0.12);
      const max = Math.min(full.max, def + 0.03);
      return { min, max, fullMin: full.min, fullMax: full.max, step: full.step };
    }
    if (key === 'tailArea') {
      // Stock is 2.15; allow expanding up to ~4.6 m^2 (clear visual + damping boost!)
      const span = full.max - full.min;
      const min = Math.max(full.min, def - span * 0.08);
      const max = Math.min(full.max, def + span * 0.45);
      return { min, max, fullMin: full.min, fullMax: full.max, step: full.step };
    }
    const span = full.max - full.min;
    const min = Math.max(full.min, def - span * 0.22);
    const max = Math.min(full.max, def + span * 0.22);
    return { min, max, fullMin: full.min, fullMax: full.max, step: full.step };
  }

  // Tier 2: 65% of full range around default
  const span = full.max - full.min;
  const min = Math.max(full.min, def - span * 0.42);
  const max = Math.min(full.max, def + span * 0.42);
  return { min, max, fullMin: full.min, fullMax: full.max, step: full.step };
}

export function createInitialSaveState(): GameSaveState {
  const paramUnlocks: Record<ParamKey, ParamUnlockState> = {
    // Only CG Position & Tail Area unlocked initially (at Tier 1 limited range) after Level 1!
    cgPos: { unlocked: true, tier: 1 },
    tailArea: { unlocked: true, tier: 1 },
    tailArm: { unlocked: false, tier: 1 },
    wingspan: { unlocked: false, tier: 1 },
    wingArea: { unlocked: false, tier: 1 },
    wingSweep: { unlocked: false, tier: 1 },
    airfoilCamber: { unlocked: false, tier: 1 },
    enginePower: { unlocked: false, tier: 1 },
  };

  return {
    version: GAME_VERSION,
    airlineName: 'COAST-AIR NEO',
    coins: 250,
    totalCoinsEarned: 250,
    completedMissions: [],
    level1Completed: false,
    hangarUnlocked: false,
    selectedMissionId: 1,
    activeClassId: 'cx04',
    ownedClasses: ['cx04'],
    designsByClass: {
      cx04: { ...AIRCRAFT_CLASSES.cx04.defaultParams },
      vt12: { ...AIRCRAFT_CLASSES.vt12.defaultParams },
      nx70: { ...AIRCRAFT_CLASSES.nx70.defaultParams },
      hx200: { ...AIRCRAFT_CLASSES.hx200.defaultParams },
    },
    paramUnlocks,
    fleet: [],
    signedContracts: [],
    flightsLogged: 0,
    bestLandingSinkMs: null,
    adminOverrides: {
      unlockAllParams: false,
      dampingMultiplier: 1.0,
      wnMultiplier: 1.0,
      windGustScale: 1.0,
      showPhysicsVectors: true,
    },
  };
}
