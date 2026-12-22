import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Cpu,
  Download,
  MapPin,
  MousePointer2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Wind,
} from 'lucide-react';
import { MissionRingDef, MissionSpec, MissionWindDef } from '../types/game';
import { MISSIONS } from '../sim/aircraftCatalog';
import { buildDefaultMissionCourse, DEPARTURE_RUNWAY_END_X } from '../sim/flightEngine';
import { clamp } from '../sim/flightDynamics';
import { soundEngine } from '../audio/soundEngine';

type EditorTool = 'move' | 'cyan' | 'gold' | 'approach' | 'wind' | 'delete';

interface LevelEditorProps {
  missions: MissionSpec[];
  onSaveMissions: (nextMissions: MissionSpec[]) => void;
  onPlaytestMission: (missionId: number) => void;
  onOpenAdmin: () => void;
  onExitHidden: () => void;
}

export const LevelEditor: React.FC<LevelEditorProps> = ({
  missions,
  onSaveMissions,
  onPlaytestMission,
  onOpenAdmin,
  onExitHidden,
}) => {
  const [selectedId, setSelectedId] = useState<number>(missions[0]?.id ?? 1);
  const [tool, setTool] = useState<EditorTool>('move');
  const [showJsonBox, setShowJsonBox] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRingIdRef = useRef<number | null>(null);

  const activeMission = useMemo(
    () => missions.find((m) => m.id === selectedId) ?? missions[0],
    [missions, selectedId]
  );

  // Materialize effective rings & wind bands for editing
  const course = useMemo(() => {
    const fallback = buildDefaultMissionCourse(activeMission);
    return {
      rings:
        activeMission.customRings && activeMission.customRings.length > 0
          ? activeMission.customRings
          : fallback.rings,
      windBands:
        activeMission.customWindBands !== undefined
          ? activeMission.customWindBands
          : fallback.windBands,
    };
  }, [activeMission]);

  const updateActiveMission = useCallback(
    (patch: Partial<MissionSpec>) => {
      const next = missions.map((m) => (m.id === activeMission.id ? { ...m, ...patch } : m));
      onSaveMissions(next);
    },
    [missions, activeMission.id, onSaveMissions]
  );

  const handleCreateNewLevel = () => {
    soundEngine.playUpgrade();
    const maxId = missions.reduce((acc, m) => Math.max(acc, m.id), 0);
    const nextId = maxId + 1;
    const code = `LVL-${String(nextId).padStart(2, '0')}`;
    const prev = missions[missions.length - 1];
    const newMission: MissionSpec = {
      id: nextId,
      code,
      title: `Custom Sector ${nextId}`,
      origin: prev?.destination ?? 'Coastal Port 07',
      destination: `Skyport Deck ${nextId}`,
      distanceM: 3600,
      targetAltMin: 200,
      targetAltMax: 400,
      runwayLengthM: 1550,
      windStrength: 0.55,
      maxLandingSinkMs: 3.4,
      baseReward: 2500 + nextId * 650,
      difficulty: 'REGIONAL',
      description: 'Custom engineered cyber-corridor created in the Level Editor.',
      mapX: clamp(((nextId * 137) % 620) + 90, 90, 710),
      mapY: clamp(((nextId * 97) % 250) + 70, 70, 325),
      mapSector: `SECTOR 0${nextId} • CUSTOM`,
      isCustom: true,
    };
    const defCourse = buildDefaultMissionCourse(newMission);
    newMission.customRings = defCourse.rings;
    newMission.customWindBands = defCourse.windBands;
    onSaveMissions([...missions, newMission]);
    setSelectedId(nextId);
    requestAnimationFrame(() => {
      document.getElementById(`editor-select-${nextId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  };

  const handleDuplicateLevel = () => {
    soundEngine.playUiClick();
    const maxId = missions.reduce((acc, m) => Math.max(acc, m.id), 0);
    const nextId = maxId + 1;
    const clone: MissionSpec = {
      ...activeMission,
      id: nextId,
      code: `LVL-${String(nextId).padStart(2, '0')}`,
      title: `${activeMission.title} (Copy)`,
      mapX: clamp((activeMission.mapX ?? 350) + 45, 80, 720),
      mapY: clamp((activeMission.mapY ?? 200) - 35, 65, 335),
      customRings: course.rings.map((r) => ({ ...r })),
      customWindBands: course.windBands.map((w) => ({ ...w })),
      isCustom: true,
    };
    onSaveMissions([...missions, clone]);
    setSelectedId(nextId);
    requestAnimationFrame(() => {
      document.getElementById(`editor-select-${nextId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  };

  const handleDeleteOrResetLevel = () => {
    const builtIn = MISSIONS.find((m) => m.id === activeMission.id);
    if (builtIn) {
      soundEngine.playUiClick();
      const next = missions.map((m) => (m.id === activeMission.id ? { ...builtIn } : m));
      onSaveMissions(next);
    } else if (missions.length > 1) {
      soundEngine.playUiClick();
      const next = missions.filter((m) => m.id !== activeMission.id);
      onSaveMissions(next);
      setSelectedId(next[0].id);
    }
  };

  const handleResetAllLevels = () => {
    soundEngine.playUiClick();
    onSaveMissions(MISSIONS.map((m) => ({ ...m })));
    setSelectedId(1);
  };

  const handleAutoFillCourse = () => {
    soundEngine.playUpgrade();
    const gen = buildDefaultMissionCourse(activeMission);
    updateActiveMission({
      customRings: gen.rings,
      customWindBands: gen.windBands,
    });
  };

  // World-to-canvas mapping for the side-profile course canvas
  const getCanvasMetrics = useCallback(
    (w: number, h: number) => {
      const totalWorldX = DEPARTURE_RUNWAY_END_X + activeMission.distanceM + activeMission.runwayLengthM + 200;
      const maxWorldAlt = Math.max(580, activeMission.targetAltMax + 220);
      const padL = 24;
      const padR = 24;
      const padT = 22;
      const padB = 34;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;

      const worldToX = (wx: number) => padL + (wx / totalWorldX) * plotW;
      const worldToY = (alt: number) => h - padB - (alt / maxWorldAlt) * plotH;
      const xToWorld = (px: number) => ((px - padL) / plotW) * totalWorldX;
      const yToAlt = (py: number) => clamp(((h - padB - py) / plotH) * maxWorldAlt, 22, maxWorldAlt - 15);
      return { totalWorldX, maxWorldAlt, padL, padR, padT, padB, worldToX, worldToY, xToWorld, yToAlt };
    },
    [activeMission]
  );

  // Render interactive Course Editor Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, rect.width);
    const h = Math.max(200, rect.height);
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#071324';
    ctx.fillRect(0, 0, w, h);

    const { worldToX, worldToY, padL, padR, padB } = getCanvasMetrics(w, h);
    const depEndX = DEPARTURE_RUNWAY_END_X;
    const destStartX = depEndX + activeMission.distanceM;
    const destEndX = destStartX + activeMission.runwayLengthM;

    // Altitude grid lines
    ctx.strokeStyle = 'rgba(38, 232, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#6f92b5';
    for (let alt = 100; alt <= 600; alt += 100) {
      const y = worldToY(alt);
      if (y < 14) break;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.fillText(`${alt}m`, 4, y + 3);
    }

    // Target Cruise Corridor shading
    const cTop = worldToY(activeMission.targetAltMax);
    const cBot = worldToY(activeMission.targetAltMin);
    ctx.fillStyle = 'rgba(38, 232, 255, 0.07)';
    ctx.fillRect(worldToX(depEndX), cTop, worldToX(destStartX) - worldToX(depEndX), cBot - cTop);
    ctx.strokeStyle = 'rgba(38, 232, 255, 0.25)';
    ctx.setLineDash([5, 5]);
    ctx.strokeRect(worldToX(depEndX), cTop, worldToX(destStartX) - worldToX(depEndX), cBot - cTop);
    ctx.setLineDash([]);

    // Wind Gust Bands
    for (const wb of course.windBands) {
      const x1 = worldToX(depEndX + wb.xStartOffsetM);
      const x2 = worldToX(depEndX + wb.xEndOffsetM);
      const y1 = worldToY(wb.altMax);
      const y2 = worldToY(wb.altMin);
      ctx.fillStyle = 'rgba(255, 77, 121, 0.18)';
      ctx.strokeStyle = 'rgba(255, 77, 121, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      ctx.fillStyle = '#ff8aa8';
      ctx.fillText(`WIND ${Math.round(wb.strength * 100)}%`, x1 + 3, Math.max(12, y1 - 4));
    }

    // Ground & Runways
    const deckY = worldToY(0);
    ctx.strokeStyle = 'rgba(38, 232, 255, 0.35)';
    ctx.beginPath();
    ctx.moveTo(padL, deckY);
    ctx.lineTo(w - padR, deckY);
    ctx.stroke();

    // Departure runway
    ctx.fillStyle = '#26e8ff';
    ctx.fillRect(worldToX(0), deckY - 3, worldToX(depEndX) - worldToX(0), 6);
    ctx.fillText('DEP', worldToX(depEndX * 0.35), h - padB + 16);

    // Destination runway (with PERFECT ×2.5 green start!)
    const destPx1 = worldToX(destStartX);
    const destPxW = worldToX(destEndX) - destPx1;
    ctx.fillStyle = '#9dff47';
    ctx.fillRect(destPx1, deckY - 4, destPxW * 0.34, 8);
    ctx.fillStyle = '#26e8ff';
    ctx.fillRect(destPx1 + destPxW * 0.34, deckY - 3, destPxW * 0.66, 6);
    ctx.fillStyle = '#9dff47';
    ctx.fillText(`DEST (${activeMission.runwayLengthM}m)`, destPx1, h - padB + 16);

    // Sorted flight guide curve through rings
    const sortedRings = [...course.rings].sort((a, b) => a.xOffsetM - b.xOffsetM);
    if (sortedRings.length > 0) {
      ctx.strokeStyle = 'rgba(157, 255, 71, 0.32)';
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(worldToX(depEndX * 0.8), deckY);
      for (const r of sortedRings) {
        ctx.lineTo(worldToX(depEndX + r.xOffsetM), worldToY(r.alt));
      }
      ctx.lineTo(worldToX(destStartX + 180), deckY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Rings
    for (const r of sortedRings) {
      const rx = worldToX(depEndX + r.xOffsetM);
      const ry = worldToY(r.alt);
      const col = r.kind === 'gold' ? '#ffc845' : r.kind === 'approach' ? '#9dff47' : '#26e8ff';
      ctx.strokeStyle = col;
      ctx.fillStyle = 'rgba(7, 17, 30, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(rx, ry, 7, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(r.kind === 'gold' ? '★' : '$', rx, ry);
    }

    ctx.restore();
  }, [activeMission, course, getCanvasMetrics]);

  // Pointer interactions on the Course Canvas (place / drag / delete rings & wind bands!)
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { worldToX, worldToY, xToWorld, yToAlt } = getCanvasMetrics(rect.width, rect.height);
    const depEndX = DEPARTURE_RUNWAY_END_X;

    // Hit-test existing rings first
    const hitRing = course.rings.find((r) => {
      const rx = worldToX(depEndX + r.xOffsetM);
      const ry = worldToY(r.alt);
      return Math.hypot(px - rx, py - ry) < 18;
    });

    if (tool === 'delete') {
      if (hitRing) {
        soundEngine.playUiClick();
        updateActiveMission({
          customRings: course.rings.filter((r) => r.id !== hitRing.id),
          customWindBands: course.windBands,
        });
        return;
      }
      // Hit-test wind bands
      const hitWindIdx = course.windBands.findIndex((wb) => {
        const x1 = worldToX(depEndX + wb.xStartOffsetM);
        const x2 = worldToX(depEndX + wb.xEndOffsetM);
        const y1 = worldToY(wb.altMax);
        const y2 = worldToY(wb.altMin);
        return px >= x1 && px <= x2 && py >= y1 && py <= y2;
      });
      if (hitWindIdx >= 0) {
        soundEngine.playUiClick();
        updateActiveMission({
          customRings: course.rings,
          customWindBands: course.windBands.filter((_, idx) => idx !== hitWindIdx),
        });
      }
      return;
    }

    if (tool === 'move') {
      if (hitRing) {
        dragRingIdRef.current = hitRing.id;
      }
      return;
    }

    const worldX = xToWorld(px);
    const xOffsetM = Math.round(clamp(worldX - depEndX, 60, activeMission.distanceM - 60));
    const alt = Math.round(yToAlt(py));

    if (tool === 'wind') {
      soundEngine.playUiClick();
      const newBand: MissionWindDef = {
        xStartOffsetM: Math.max(80, xOffsetM - 220),
        xEndOffsetM: Math.min(activeMission.distanceM - 80, xOffsetM + 220),
        altMin: Math.max(25, alt - 70),
        altMax: alt + 70,
        strength: Math.max(0.35, activeMission.windStrength),
      };
      updateActiveMission({
        customRings: course.rings,
        customWindBands: [...course.windBands, newBand],
      });
      return;
    }

    // Add Cyan / Gold / Approach ring!
    soundEngine.playRingCollect(2, tool === 'gold');
    const nextRingId = course.rings.reduce((m, r) => Math.max(m, r.id), 0) + 1;
    const newRing: MissionRingDef = {
      id: nextRingId,
      xOffsetM,
      alt,
      radiusM: tool === 'gold' ? 36 : 42,
      kind: tool,
      baseCoins: tool === 'gold' ? 95 : tool === 'approach' ? 70 : 50,
    };
    updateActiveMission({
      customRings: [...course.rings, newRing].sort((a, b) => a.xOffsetM - b.xOffsetM),
      customWindBands: course.windBands,
    });
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragRingIdRef.current === null) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { xToWorld, yToAlt } = getCanvasMetrics(rect.width, rect.height);
    const xOffsetM = Math.round(
      clamp(xToWorld(px) - DEPARTURE_RUNWAY_END_X, 60, activeMission.distanceM - 60)
    );
    const alt = Math.round(yToAlt(py));
    const dragId = dragRingIdRef.current;
    updateActiveMission({
      customRings: course.rings.map((r) => (r.id === dragId ? { ...r, xOffsetM, alt } : r)),
      customWindBands: course.windBands,
    });
  };

  const handleCanvasPointerUp = () => {
    dragRingIdRef.current = null;
  };

  const handleMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mapX = Math.round(clamp(((e.clientX - rect.left) / rect.width) * 800, 65, 735));
    const mapY = Math.round(clamp(((e.clientY - rect.top) / rect.height) * 400, 55, 345));
    soundEngine.playUiClick();
    updateActiveMission({ mapX, mapY });
  };

  const handleOpenJsonExport = () => {
    setJsonError(null);
    setJsonText(JSON.stringify(missions, null, 2));
    setShowJsonBox(true);
  };

  const handleApplyJsonImport = () => {
    try {
      const parsed = JSON.parse(jsonText) as MissionSpec[];
      if (!Array.isArray(parsed) || parsed.length === 0 || typeof parsed[0].id !== 'number') {
        throw new Error('JSON must be a non-empty array of MissionSpec objects.');
      }
      onSaveMissions(parsed);
      setSelectedId(parsed[0].id);
      setShowJsonBox(false);
      soundEngine.playUpgrade();
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Invalid JSON');
    }
  };

  const isBuiltIn = MISSIONS.some((m) => m.id === activeMission.id);

  return (
    <div className="editor-page-layout">
      {/* HIDDEN DEV HEADER */}
      <div className="admin-header-strip">
        <div>
          <span className="admin-kicker">HIDDEN DEVELOPER ROUTE // #/editor</span>
          <h2>
            <Sparkles size={19} className="text-lime" /> LEVEL & COURSE DESIGN EDITOR ({missions.length} LEVELS)
          </h2>
        </div>

        <div className="admin-quick-tools">
          <button id="btn-editor-new" className="btn-cyber-lime" onClick={handleCreateNewLevel}>
            <Plus size={14} />
            <span>NEW LEVEL</span>
          </button>
          <button
            id="btn-editor-playtest"
            className="btn-cyber-coral"
            onClick={() => onPlaytestMission(activeMission.id)}
          >
            <Play size={14} />
            <span>PLAYTEST {activeMission.code}</span>
          </button>
          <button id="btn-editor-json" className="btn-cyber-outline" onClick={handleOpenJsonExport}>
            <Download size={14} />
            <span>JSON EXPORT/IMPORT</span>
          </button>
          <button id="btn-editor-admin" className="btn-cyber-outline" onClick={onOpenAdmin}>
            <Cpu size={14} />
            <span>ADMIN (#/admin)</span>
          </button>
          <button id="btn-editor-back" className="btn-cyber-outline" onClick={onExitHidden}>
            <ArrowLeft size={14} />
            <span>BACK TO GAME</span>
          </button>
        </div>
      </div>

      {/* MAIN 3-COLUMN EDITOR WORKSPACE */}
      <div className="editor-grid">
        {/* LEFT: LEVEL LIST */}
        <aside className="editor-col-list">
          <div className="panel-section-head">
            <span>ALL LEVELS</span>
            <button className="btn-micro-ghost" onClick={handleResetAllLevels} title="Restore all default levels">
              <RotateCcw size={11} /> RESET ALL
            </button>
          </div>
          <div className="editor-level-list">
            {missions.map((m) => (
              <button
                key={m.id}
                id={`editor-select-${m.id}`}
                className={`editor-level-item ${m.id === activeMission.id ? 'active' : ''}`}
                onClick={() => setSelectedId(m.id)}
              >
                <div className="eli-top">
                  <span className="mission-code">{m.code}</span>
                  <span className="eli-diff">{m.isCustom ? 'CUSTOM' : m.difficulty}</span>
                </div>
                <strong>{m.title}</strong>
                <span className="eli-sub">
                  {(m.distanceM / 1000).toFixed(1)}km • {m.destination}
                </span>
              </button>
            ))}
          </div>
          <div className="editor-list-actions">
            <button className="btn-cyber-outline small full-w" onClick={handleDuplicateLevel}>
              <Copy size={12} /> DUPLICATE
            </button>
            <button className="btn-cyber-danger small full-w" onClick={handleDeleteOrResetLevel}>
              <Trash2 size={12} /> {isBuiltIn ? 'RESET DEFAULT' : 'DELETE LEVEL'}
            </button>
          </div>
        </aside>

        {/* CENTER: INTERACTIVE VISUAL COURSE CANVAS + MINI MAP POSITIONER */}
        <section className="editor-col-canvas">
          <div className="editor-toolbar">
            {(
              [
                ['move', 'DRAG', <MousePointer2 key="m" size={12} />],
                ['cyan', 'CYAN $', <Plus key="c" size={12} />],
                ['gold', 'GOLD ★', <Plus key="g" size={12} />],
                ['approach', 'APPROACH', <Plus key="a" size={12} />],
                ['wind', 'WIND', <Wind key="w" size={12} />],
                ['delete', 'DELETE', <Trash2 key="d" size={12} />],
              ] as [EditorTool, string, React.ReactNode][]
            ).map(([t, label, icon]) => (
              <button
                key={t}
                className={`editor-tool-btn ${tool === t ? 'active' : ''} ${t === 'delete' ? 'danger' : ''}`}
                onClick={() => setTool(t)}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
            <button className="editor-tool-btn auto-btn" onClick={handleAutoFillCourse}>
              <Sparkles size={12} />
              <span>AUTO-FILL</span>
            </button>
          </div>

          <div className="editor-course-wrap">
            <div className="editor-canvas-hint">
              {tool === 'move'
                ? 'Drag any ring on the course to reposition it.'
                : tool === 'delete'
                  ? 'Click any ring or pink wind zone to delete it.'
                  : `Click anywhere in the sky to place a ${tool.toUpperCase()} element!`}
            </div>
            <canvas
              ref={canvasRef}
              className="editor-course-canvas"
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerLeave={handleCanvasPointerUp}
            />
            <div className="editor-course-stats">
              <span>RINGS: <strong>{course.rings.length}</strong></span>
              <span>WIND ZONES: <strong>{course.windBands.length}</strong></span>
              <span>TOTAL COURSE: <strong>{((activeMission.distanceM + activeMission.runwayLengthM) / 1000).toFixed(2)} km</strong></span>
            </div>
          </div>

          {/* Mini Archipelago Map Coordinate Picker */}
          <div className="editor-mini-map-card">
            <div className="panel-section-head">
              <span>
                <MapPin size={13} /> MAP LOCATION (CLICK TO PLACE ISLAND NODE)
              </span>
              <span className="text-lime">
                X:{activeMission.mapX ?? 350} • Y:{activeMission.mapY ?? 200}
              </span>
            </div>
            <svg viewBox="0 0 800 400" className="editor-mini-map-svg" onClick={handleMapClick}>
              <rect x="0" y="0" width="800" height="400" fill="#071324" />
              {[160, 320, 480, 640].map((gx) => (
                <line key={gx} x1={gx} y1={0} x2={gx} y2={400} stroke="rgba(38,232,255,0.1)" />
              ))}
              {[100, 200, 300].map((gy) => (
                <line key={gy} x1={0} y1={gy} x2={800} y2={gy} stroke="rgba(38,232,255,0.1)" />
              ))}
              {missions.map((m) => {
                const mx = m.mapX ?? 120 + m.id * 90;
                const my = m.mapY ?? 200;
                const sel = m.id === activeMission.id;
                return (
                  <g key={m.id}>
                    <circle
                      cx={mx}
                      cy={my}
                      r={sel ? 16 : 11}
                      fill={sel ? '#9dff47' : '#0f2744'}
                      stroke={sel ? '#ffffff' : '#26e8ff'}
                      strokeWidth="2.2"
                    />
                    <text
                      x={mx}
                      y={my + 4}
                      textAnchor="middle"
                      fill={sel ? '#060d17' : '#26e8ff'}
                      fontSize="11"
                      fontWeight="700"
                      fontFamily="'JetBrains Mono', monospace"
                    >
                      {m.id}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* RIGHT: MISSION PROPERTIES FORM */}
        <aside className="editor-col-props">
          <div className="panel-section-head">
            <span>LEVEL PROPERTIES</span>
            <span className="text-lime">{activeMission.code}</span>
          </div>

          <div className="editor-form-grid">
            <label>
              <span>Code</span>
              <input
                type="text"
                value={activeMission.code}
                onChange={(e) => updateActiveMission({ code: e.target.value.toUpperCase() })}
              />
            </label>
            <label>
              <span>Difficulty</span>
              <select
                value={activeMission.difficulty}
                onChange={(e) =>
                  updateActiveMission({
                    difficulty: e.target.value as MissionSpec['difficulty'],
                  })
                }
              >
                <option value="TRAINING">TRAINING</option>
                <option value="COMMUTER">COMMUTER</option>
                <option value="REGIONAL">REGIONAL</option>
                <option value="EXPRESS">EXPRESS</option>
                <option value="STRATOS">STRATOS</option>
              </select>
            </label>

            <label className="span-2">
              <span>Level Title</span>
              <input
                type="text"
                value={activeMission.title}
                onChange={(e) => updateActiveMission({ title: e.target.value })}
              />
            </label>

            <label>
              <span>Origin Skyport</span>
              <input
                type="text"
                value={activeMission.origin}
                onChange={(e) => updateActiveMission({ origin: e.target.value })}
              />
            </label>
            <label>
              <span>Destination Skyport</span>
              <input
                type="text"
                value={activeMission.destination}
                onChange={(e) => updateActiveMission({ destination: e.target.value })}
              />
            </label>

            <label>
              <span>Distance (m)</span>
              <input
                type="number"
                min={1400}
                max={9500}
                step={100}
                value={activeMission.distanceM}
                onChange={(e) => updateActiveMission({ distanceM: Number(e.target.value) || 2400 })}
              />
            </label>
            <label>
              <span>Runway Length (m)</span>
              <input
                type="number"
                min={800}
                max={2600}
                step={50}
                value={activeMission.runwayLengthM}
                onChange={(e) =>
                  updateActiveMission({ runwayLengthM: Number(e.target.value) || 1500 })
                }
              />
            </label>

            <label>
              <span>Cruise Alt Min (m)</span>
              <input
                type="number"
                min={80}
                max={600}
                step={10}
                value={activeMission.targetAltMin}
                onChange={(e) =>
                  updateActiveMission({ targetAltMin: Number(e.target.value) || 150 })
                }
              />
            </label>
            <label>
              <span>Cruise Alt Max (m)</span>
              <input
                type="number"
                min={150}
                max={900}
                step={10}
                value={activeMission.targetAltMax}
                onChange={(e) =>
                  updateActiveMission({ targetAltMax: Number(e.target.value) || 320 })
                }
              />
            </label>

            <label>
              <span>Wind Strength (0–2.0)</span>
              <input
                type="number"
                min={0}
                max={2}
                step={0.05}
                value={activeMission.windStrength}
                onChange={(e) =>
                  updateActiveMission({ windStrength: clamp(Number(e.target.value) || 0, 0, 2) })
                }
              />
            </label>
            <label>
              <span>Max Sink Rate (m/s)</span>
              <input
                type="number"
                min={1.5}
                max={7}
                step={0.1}
                value={activeMission.maxLandingSinkMs}
                onChange={(e) =>
                  updateActiveMission({
                    maxLandingSinkMs: clamp(Number(e.target.value) || 3.5, 1.5, 7),
                  })
                }
              />
            </label>

            <label>
              <span>Base Coin Reward ($)</span>
              <input
                type="number"
                min={200}
                max={50000}
                step={100}
                value={activeMission.baseReward}
                onChange={(e) =>
                  updateActiveMission({ baseReward: Math.max(100, Number(e.target.value) || 1000) })
                }
              />
            </label>
            <label>
              <span>Map Sector Label</span>
              <input
                type="text"
                value={activeMission.mapSector ?? ''}
                onChange={(e) => updateActiveMission({ mapSector: e.target.value })}
              />
            </label>

            <label className="span-2">
              <span>Briefing Description</span>
              <textarea
                rows={3}
                value={activeMission.description}
                onChange={(e) => updateActiveMission({ description: e.target.value })}
              />
            </label>
          </div>
        </aside>
      </div>

      {/* JSON EXPORT / IMPORT MODAL */}
      {showJsonBox && (
        <div className="flight-modal-backdrop">
          <div className="flight-debrief-card">
            <div className="debrief-header">
              <div>
                <span className="debrief-kicker">LEVEL PACK SERIALIZATION</span>
                <h2>EXPORT / IMPORT LEVELS JSON</h2>
              </div>
            </div>
            <textarea
              className="editor-json-textarea"
              rows={12}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
            />
            {jsonError && <p className="text-coral">{jsonError}</p>}
            <div className="debrief-actions">
              <button
                className="btn-cyber-outline"
                onClick={() => {
                  navigator.clipboard?.writeText(jsonText).catch(() => {});
                }}
              >
                <Copy size={14} /> COPY JSON
              </button>
              <button className="btn-cyber-lime" onClick={handleApplyJsonImport}>
                <Upload size={14} /> APPLY IMPORT
              </button>
              <button className="btn-cyber-outline" onClick={() => setShowJsonBox(false)}>
                CLOSE
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
