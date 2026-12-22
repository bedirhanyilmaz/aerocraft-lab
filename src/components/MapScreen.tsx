import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Coins,
  Compass,
  Lock,
  MapPin,
  Plane,
  Sliders,
  Star,
  Wind,
} from 'lucide-react';
import { GameSaveState, GameTab, MissionSpec } from '../types/game';
import { AIRCRAFT_CLASSES, MISSIONS } from '../sim/aircraftCatalog';
import { computeAeroMetrics } from '../sim/flightDynamics';
import { soundEngine } from '../audio/soundEngine';

interface MapScreenProps {
  save: GameSaveState;
  onLaunchMission: (missionId: number) => void;
  onNavigate: (tab: GameTab) => void;
}

// Map node coordinates on a clean 800x400 SVG Pacific Cyber-Archipelago projection
const MAP_NODES: Record<
  number,
  { x: number; y: number; islandPath: string; sector: string }
> = {
  1: {
    x: 118,
    y: 300,
    islandPath: 'M55,325 Q85,265 148,278 Q182,302 155,342 Q98,358 55,325 Z',
    sector: 'SECTOR 01 • BAY COAST',
  },
  2: {
    x: 268,
    y: 228,
    islandPath: 'M210,248 Q242,188 308,200 Q332,232 296,265 Q236,276 210,248 Z',
    sector: 'SECTOR 02 • NEON SPIRE',
  },
  3: {
    x: 424,
    y: 280,
    islandPath: 'M368,295 Q405,244 468,258 Q494,292 456,322 Q395,332 368,295 Z',
    sector: 'SECTOR 03 • KUROSHIO',
  },
  4: {
    x: 565,
    y: 170,
    islandPath: 'M508,186 Q545,132 612,144 Q635,178 596,208 Q535,216 508,186 Z',
    sector: 'SECTOR 04 • AETHER DECK',
  },
  5: {
    x: 695,
    y: 98,
    islandPath: 'M642,112 Q676,58 742,68 Q766,104 732,134 Q668,142 642,112 Z',
    sector: 'SECTOR 05 • CITADEL ORBITAL',
  },
};

export const MapScreen: React.FC<MapScreenProps> = ({
  save,
  onLaunchMission,
  onNavigate,
}) => {
  const [focusedId, setFocusedId] = useState<number>(save.selectedMissionId);

  const isLevelUnlocked = (id: number): boolean => {
    if (id === 1) return true;
    if (save.adminOverrides.unlockAllParams) return true;
    // Level 2 unlocks as soon as Level 1 test flight / Hangar unlocks; Level N unlocks after Level N-1!
    if (id === 2) return save.hangarUnlocked || save.completedMissions.includes(1);
    return save.completedMissions.includes(id - 1);
  };

  const selectedMission: MissionSpec =
    MISSIONS.find((m) => m.id === focusedId) ?? MISSIONS[0];
  const selectedUnlocked = isLevelUnlocked(selectedMission.id);
  const selectedRec = save.levelRecords[selectedMission.id];

  const activeSpec = AIRCRAFT_CLASSES[save.activeClassId];
  const activeMetrics = useMemo(
    () =>
      computeAeroMetrics(
        save.activeClassId,
        save.designsByClass[save.activeClassId],
        save.adminOverrides
      ),
    [save.activeClassId, save.designsByClass, save.adminOverrides]
  );

  const totalStars = useMemo(
    () =>
      MISSIONS.reduce(
        (acc, m) => acc + (save.levelRecords[m.id]?.bestStars ?? 0),
        0
      ),
    [save.levelRecords]
  );

  return (
    <div className="map-page-layout">
      {/* LEFT / TOP: INTERACTIVE CYBER-ARCHIPELAGO ROUTE MAP */}
      <section className="map-canvas-panel">
        <div className="map-panel-head">
          <div>
            <span className="admin-kicker">PACIFIC CYBER-ARCHIPELAGO FLIGHT CORRIDOR</span>
            <h2>
              <Compass size={19} className="text-cyan" /> MISSION ROUTE MAP
            </h2>
          </div>
          <div className="map-stars-summary">
            <Star size={15} className="icon-gold" fill="currentColor" />
            <strong>
              {totalStars} / {MISSIONS.length * 3}
            </strong>
            <span>STARS</span>
          </div>
        </div>

        <div className="map-svg-wrap">
          <svg
            viewBox="0 0 800 400"
            className="cyber-map-svg"
            role="img"
            aria-label="AeroCraft Lab Level Map"
          >
            <defs>
              <radialGradient id="oceanGlow" cx="50%" cy="50%" r="65%">
                <stop offset="0%" stopColor="#122b49" />
                <stop offset="100%" stopColor="#06101e" />
              </radialGradient>
              <filter id="neonGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Ocean Base */}
            <rect x="0" y="0" width="800" height="400" fill="url(#oceanGlow)" />

            {/* Tactical Coordinate Grid */}
            {[100, 200, 300, 400, 500, 600, 700].map((gx) => (
              <line
                key={`gx-${gx}`}
                x1={gx}
                y1={0}
                x2={gx}
                y2={400}
                stroke="rgba(38,232,255,0.08)"
                strokeWidth="1"
              />
            ))}
            {[80, 160, 240, 320].map((gy) => (
              <line
                key={`gy-${gy}`}
                x1={0}
                y1={gy}
                x2={800}
                y2={gy}
                stroke="rgba(38,232,255,0.08)"
                strokeWidth="1"
              />
            ))}

            {/* Radar Sweep Concentric Rings */}
            <circle cx="400" cy="210" r="110" fill="none" stroke="rgba(38,232,255,0.09)" strokeDasharray="6 6" />
            <circle cx="400" cy="210" r="215" fill="none" stroke="rgba(38,232,255,0.07)" strokeDasharray="8 8" />
            <circle cx="400" cy="210" r="320" fill="none" stroke="rgba(38,232,255,0.05)" />

            {/* Stylized Neon Islands */}
            {MISSIONS.map((m) => {
              const node = MAP_NODES[m.id];
              const unlocked = isLevelUnlocked(m.id);
              const isSelected = m.id === focusedId;
              return (
                <path
                  key={`island-${m.id}`}
                  d={node.islandPath}
                  fill={isSelected ? 'rgba(38,232,255,0.22)' : unlocked ? 'rgba(20,52,82,0.85)' : 'rgba(13,27,45,0.65)'}
                  stroke={isSelected ? '#9dff47' : unlocked ? 'rgba(38,232,255,0.55)' : 'rgba(134,166,199,0.22)'}
                  strokeWidth={isSelected ? 2.2 : 1.4}
                />
              );
            })}

            {/* Connecting Animated Flight Corridor Lines */}
            {MISSIONS.slice(0, -1).map((m) => {
              const a = MAP_NODES[m.id];
              const b = MAP_NODES[m.id + 1];
              const nextUnlocked = isLevelUnlocked(m.id + 1);
              const isActiveLeg = focusedId === m.id + 1 || focusedId === m.id;
              return (
                <g key={`leg-${m.id}`}>
                  <path
                    d={`M ${a.x} ${a.y} Q ${(a.x + b.x) / 2} ${(a.y + b.y) / 2 - 28} ${b.x} ${b.y}`}
                    fill="none"
                    stroke={
                      nextUnlocked
                        ? isActiveLeg
                          ? '#9dff47'
                          : '#26e8ff'
                        : 'rgba(134,166,199,0.25)'
                    }
                    strokeWidth={isActiveLeg ? 3 : 2}
                    strokeDasharray={nextUnlocked ? '8 6' : '4 6'}
                    className={nextUnlocked ? 'map-route-animated' : ''}
                  />
                </g>
              );
            })}

            {/* Interactive Level Nodes */}
            {MISSIONS.map((m) => {
              const node = MAP_NODES[m.id];
              const unlocked = isLevelUnlocked(m.id);
              const cleared = save.completedMissions.includes(m.id);
              const rec = save.levelRecords[m.id];
              const isSelected = m.id === focusedId;
              const nodeColor = isSelected
                ? '#9dff47'
                : cleared
                  ? '#26e8ff'
                  : unlocked
                    ? '#ffc845'
                    : '#ff4d79';

              return (
                <g
                  key={`node-${m.id}`}
                  id={`map-node-${m.id}`}
                  className={`map-node-group ${unlocked ? 'clickable' : 'locked'}`}
                  onClick={() => {
                    soundEngine.playUiClick();
                    setFocusedId(m.id);
                  }}
                >
                  {/* Selection Halo */}
                  {isSelected && (
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="27"
                      fill="none"
                      stroke="#9dff47"
                      strokeWidth="2"
                      opacity="0.7"
                      filter="url(#neonGlow)"
                    />
                  )}
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r="18"
                    fill="#071324"
                    stroke={nodeColor}
                    strokeWidth={isSelected ? 3.2 : 2.4}
                    filter={isSelected ? 'url(#neonGlow)' : undefined}
                  />
                  <text
                    x={node.x}
                    y={node.y + 4}
                    textAnchor="middle"
                    fill={nodeColor}
                    fontFamily="'Chakra Petch', sans-serif"
                    fontWeight="700"
                    fontSize="13"
                  >
                    {unlocked ? `0${m.id}` : '🔒'}
                  </text>

                  {/* Node Label Plate */}
                  <rect
                    x={node.x - 62}
                    y={node.y + 23}
                    width="124"
                    height="30"
                    rx="5"
                    fill="rgba(7,17,30,0.9)"
                    stroke={isSelected ? '#9dff47' : 'rgba(38,232,255,0.3)'}
                    strokeWidth="1"
                  />
                  <text
                    x={node.x}
                    y={node.y + 36}
                    textAnchor="middle"
                    fill="#edf5ff"
                    fontFamily="'Chakra Petch', sans-serif"
                    fontWeight="700"
                    fontSize="10.5"
                  >
                    {m.destination.toUpperCase()}
                  </text>
                  <text
                    x={node.x}
                    y={node.y + 48}
                    textAnchor="middle"
                    fill={rec ? '#ffc845' : unlocked ? '#9dff47' : '#86a6c7'}
                    fontFamily="'JetBrains Mono', monospace"
                    fontWeight="700"
                    fontSize="9"
                  >
                    {rec
                      ? `${'★'.repeat(rec.bestStars)}${'☆'.repeat(3 - rec.bestStars)} • ${rec.bestGrade}`
                      : unlocked
                        ? 'READY TO FLY'
                        : 'LOCKED'}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Quick Horizontal Level Selector Pills (great for fast mobile tapping!) */}
        <div className="map-level-strip">
          {MISSIONS.map((m) => {
            const unlocked = isLevelUnlocked(m.id);
            const rec = save.levelRecords[m.id];
            const active = m.id === focusedId;
            return (
              <button
                key={m.id}
                id={`btn-map-lvl-${m.id}`}
                className={`map-lvl-pill ${active ? 'active' : ''} ${unlocked ? '' : 'locked'}`}
                onClick={() => {
                  soundEngine.playUiClick();
                  setFocusedId(m.id);
                }}
              >
                <span className="pill-code">{m.code}</span>
                <strong>{m.destination}</strong>
                <span className="pill-stars">
                  {!unlocked ? (
                    <Lock size={11} />
                  ) : rec ? (
                    `${'★'.repeat(rec.bestStars)}${'☆'.repeat(3 - rec.bestStars)}`
                  ) : (
                    'NEW'
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* RIGHT / BOTTOM: SELECTED LEVEL BRIEFING & LAUNCH PANEL */}
      <aside className="map-briefing-panel">
        <div className="briefing-head">
          <span className="admin-kicker">{MAP_NODES[selectedMission.id].sector}</span>
          <div className="briefing-title-row">
            <h3>
              {selectedMission.code}: {selectedMission.title}
            </h3>
            <span className={`chart-status-pill ${selectedUnlocked ? 'pill-lime' : 'pill-coral'}`}>
              {selectedMission.difficulty}
            </span>
          </div>
          <div className="briefing-route-line">
            <MapPin size={13} className="text-cyan" />
            <span>
              {selectedMission.origin} <strong>→</strong> {selectedMission.destination}
            </span>
          </div>
        </div>

        <p className="briefing-desc">{selectedMission.description}</p>

        <div className="briefing-specs-grid">
          <div className="b-spec">
            <span>DISTANCE</span>
            <strong>{(selectedMission.distanceM / 1000).toFixed(1)} km</strong>
          </div>
          <div className="b-spec">
            <span>RUNWAY DECK</span>
            <strong className="text-cyan">{selectedMission.runwayLengthM} m</strong>
          </div>
          <div className="b-spec">
            <span>WIND GUSTS</span>
            <strong className="text-amber">
              <Wind size={12} /> {Math.round(selectedMission.windStrength * 100)}%
            </strong>
          </div>
          <div className="b-spec">
            <span>BASE PAYOUT</span>
            <strong className="text-lime">
              <Coins size={12} /> ${selectedMission.baseReward.toLocaleString()}
            </strong>
          </div>
        </div>

        {/* Best Record Card */}
        <div className="briefing-record-box">
          <div className="rec-head">
            <span>YOUR LEVEL RECORD</span>
            <div className="rec-stars">
              {[1, 2, 3].map((n) => (
                <Star
                  key={n}
                  size={15}
                  className={selectedRec && selectedRec.bestStars >= n ? 'icon-gold' : 'star-dim'}
                  fill={selectedRec && selectedRec.bestStars >= n ? 'currentColor' : 'none'}
                />
              ))}
            </div>
          </div>
          {selectedRec ? (
            <div className="rec-grid">
              <div>
                <span>BEST GRADE</span>
                <strong className="text-lime">{selectedRec.bestGrade}</strong>
              </div>
              <div>
                <span>BEST RINGS</span>
                <strong className="text-cyan">
                  {selectedRec.bestRings}/{selectedRec.ringsTotal}
                </strong>
              </div>
              <div>
                <span>SOFTEST SINK</span>
                <strong>
                  {selectedRec.bestSinkMs !== null
                    ? `${selectedRec.bestSinkMs.toFixed(1)} m/s`
                    : '—'}
                </strong>
              </div>
            </div>
          ) : (
            <div className="rec-empty">
              {selectedUnlocked
                ? 'Not cleared yet — launch and land on the green PERFECT ×2.5 deck!'
                : `Complete LVL-0${selectedMission.id - 1} to unlock this corridor.`}
            </div>
          )}
        </div>

        {/* Active Aircraft Readiness Strip */}
        <div className="briefing-aircraft-strip">
          <Plane size={16} className="text-cyan" />
          <div>
            <strong>{activeSpec.name}</strong>
            <span>
              Stability: {activeMetrics.stabilityLabel} (ζ={activeMetrics.shortPeriod.zeta.toFixed(2)}) • Opt{' '}
              {activeMetrics.overallScore}/100
            </span>
          </div>
        </div>

        <div className="briefing-cta-col">
          <button
            id="btn-map-launch"
            className="btn-quick-launch"
            disabled={!selectedUnlocked}
            onClick={() => {
              soundEngine.playUpgrade();
              onLaunchMission(selectedMission.id);
            }}
          >
            <span>
              {selectedUnlocked
                ? `LAUNCH ${selectedMission.code} — FLY NOW!`
                : `LOCKED (CLEAR LVL-0${selectedMission.id - 1} FIRST)`}
            </span>
            <ArrowRight size={17} />
          </button>

          {save.hangarUnlocked && (
            <button
              id="btn-map-hangar"
              className="btn-cyber-outline full-w"
              onClick={() => {
                soundEngine.playUiClick();
                onNavigate('design');
              }}
            >
              <Sliders size={15} />
              <span>TUNE AIRCRAFT IN DESIGN LAB</span>
            </button>
          )}
        </div>
      </aside>
    </div>
  );
};
