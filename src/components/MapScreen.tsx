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
import { AIRCRAFT_CLASSES } from '../sim/aircraftCatalog';
import { computeAeroMetrics } from '../sim/flightDynamics';
import { soundEngine } from '../audio/soundEngine';

interface MapScreenProps {
  save: GameSaveState;
  missions: MissionSpec[];
  onLaunchMission: (missionId: number) => void;
  onNavigate: (tab: GameTab) => void;
}

function getNodeGeom(m: MissionSpec, idx: number): { x: number; y: number; islandPath: string; sector: string } {
  const x = m.mapX ?? Math.min(725, 110 + idx * 140);
  const y = m.mapY ?? (idx % 2 === 0 ? 280 : 175);
  const islandPath = `M${x - 56},${y + 18} Q${x - 28},${y - 38} ${x + 34},${y - 24} Q${x + 62},${y + 6} ${x + 32},${y + 38} Q${x - 24},${y + 50} ${x - 56},${y + 18} Z`;
  const sector = m.mapSector || `SECTOR ${String(idx + 1).padStart(2, '0')} • ${m.destination.toUpperCase()}`;
  return { x, y, islandPath, sector };
}

export const MapScreen: React.FC<MapScreenProps> = ({
  save,
  missions,
  onLaunchMission,
  onNavigate,
}) => {
  const [focusedId, setFocusedId] = useState<number>(save.selectedMissionId);

  const isLevelUnlocked = (m: MissionSpec, idx: number): boolean => {
    if (idx === 0 || m.id === 1 || m.isCustom) return true;
    if (save.adminOverrides.unlockAllParams) return true;
    if (idx === 1) return save.hangarUnlocked || save.completedMissions.includes(missions[0].id);
    const prevId = missions[idx - 1]?.id;
    return prevId !== undefined && save.completedMissions.includes(prevId);
  };

  const selectedIdx = Math.max(0, missions.findIndex((m) => m.id === focusedId));
  const selectedMission: MissionSpec = missions[selectedIdx] ?? missions[0];
  const selectedUnlocked = isLevelUnlocked(selectedMission, selectedIdx);
  const selectedRec = save.levelRecords[selectedMission.id];
  const selectedGeom = getNodeGeom(selectedMission, selectedIdx);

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
      missions.reduce(
        (acc, m) => acc + (save.levelRecords[m.id]?.bestStars ?? 0),
        0
      ),
    [save.levelRecords, missions]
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
              {totalStars} / {missions.length * 3}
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

            <rect x="0" y="0" width="800" height="400" fill="url(#oceanGlow)" />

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

            <circle cx="400" cy="210" r="110" fill="none" stroke="rgba(38,232,255,0.09)" strokeDasharray="6 6" />
            <circle cx="400" cy="210" r="215" fill="none" stroke="rgba(38,232,255,0.07)" strokeDasharray="8 8" />
            <circle cx="400" cy="210" r="320" fill="none" stroke="rgba(38,232,255,0.05)" />

            {/* Stylized Neon Islands */}
            {missions.map((m, idx) => {
              const node = getNodeGeom(m, idx);
              const unlocked = isLevelUnlocked(m, idx);
              const isSelected = m.id === selectedMission.id;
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
            {missions.slice(0, -1).map((m, idx) => {
              const nextM = missions[idx + 1];
              const a = getNodeGeom(m, idx);
              const b = getNodeGeom(nextM, idx + 1);
              const nextUnlocked = isLevelUnlocked(nextM, idx + 1);
              const isActiveLeg = selectedMission.id === nextM.id || selectedMission.id === m.id;
              return (
                <g key={`leg-${m.id}-${nextM.id}`}>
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
            {missions.map((m, idx) => {
              const node = getNodeGeom(m, idx);
              const unlocked = isLevelUnlocked(m, idx);
              const cleared = save.completedMissions.includes(m.id);
              const rec = save.levelRecords[m.id];
              const isSelected = m.id === selectedMission.id;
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
                    {unlocked ? String(idx + 1).padStart(2, '0') : '🔒'}
                  </text>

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
                        ? m.isCustom
                          ? 'CUSTOM LEVEL'
                          : 'READY TO FLY'
                        : 'LOCKED'}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Quick Horizontal Level Selector Pills */}
        <div className="map-level-strip">
          {missions.map((m, idx) => {
            const unlocked = isLevelUnlocked(m, idx);
            const rec = save.levelRecords[m.id];
            const active = m.id === selectedMission.id;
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
                  ) : m.isCustom ? (
                    'CUSTOM'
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
          <span className="admin-kicker">{selectedGeom.sector}</span>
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
