import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Coins,
  FileSignature,
  Lock,
  Map as MapIcon,
  Sliders,
} from 'lucide-react';
import {
  AdminOverrides,
  AircraftClassId,
  FlightResult,
  GameSaveState,
  GameTab,
  LevelRecord,
  MissionSpec,
  ParamKey,
} from './types/game';
import {
  AIRCRAFT_CLASSES,
  AIRCRAFT_CLASS_ORDER,
  AIRLINE_ROUTES,
  AVIATION_CONTRACTS,
  GAME_VERSION,
  getEffectiveMissions,
  PARAM_META,
} from './sim/aircraftCatalog';
import { computeAeroMetrics } from './sim/flightDynamics';
import { computeContractBonuses, computeFleetMissionIncome } from './sim/flightEngine';
import { loadGameSave, resetGameSave, saveGameState } from './state/storage';
import { MapScreen } from './components/MapScreen';
import { FlightScreen } from './components/FlightScreen';
import { DesignScreen } from './components/DesignScreen';
import { FleetScreen } from './components/FleetScreen';
import { ContractsScreen } from './components/ContractsScreen';
import { AdminPanel } from './components/AdminPanel';
import { LevelEditor } from './components/LevelEditor';

import { soundEngine } from './audio/soundEngine';

const GRADE_RANK: Record<LevelRecord['bestGrade'], number> = {
  S: 5,
  A: 4,
  B: 3,
  TEST: 2,
  C: 1,
};

function readHiddenRouteFromUrl(): 'admin' | 'editor' | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash.toLowerCase().replace(/^#\/?/, '');
  const params = new URLSearchParams(window.location.search);
  const qPage = (params.get('page') ?? '').toLowerCase();
  if (hash === 'admin' || qPage === 'admin') return 'admin';
  if (hash === 'editor' || hash === 'level-editor' || qPage === 'editor') return 'editor';
  return null;
}

export const App: React.FC = () => {
  const [save, setSave] = useState<GameSaveState>(() => loadGameSave());
  const [activeTab, setActiveTab] = useState<GameTab>(
    () => readHiddenRouteFromUrl() ?? 'flight'
  );
  const [toast, setToast] = useState<string | null>(null);

  const navigateTab = useCallback((tab: GameTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      if (tab === 'admin') {
        if (window.location.hash !== '#/admin') window.location.hash = '#/admin';
      } else if (tab === 'editor') {
        if (window.location.hash !== '#/editor') window.location.hash = '#/editor';
      } else if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, []);

  // Sync when user opens or changes hidden hash links (#/admin or #/editor)
  useEffect(() => {
    const onHashChange = () => {
      const hidden = readHiddenRouteFromUrl();
      if (hidden) {
        setActiveTab(hidden);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Persist save state automatically
  useEffect(() => {
    saveGameState(save);
  }, [save]);

  // Passive real-time Airline Fleet Coin Vault accumulator (fills every 8s when fleet > 0)
  useEffect(() => {
    if (save.fleet.length === 0) return;
    const id = setInterval(() => {
      setSave((prev) => {
        const perMission = computeFleetMissionIncome(prev);
        const tickCoins = Math.max(25, Math.round(perMission * 0.18));
        return {
          ...prev,
          airlineVaultCoins: prev.airlineVaultCoins + tickCoins,
        };
      });
    }, 8000);
    return () => clearInterval(id);
  }, [save.fleet.length]);

  const effectiveMissions = useMemo(() => getEffectiveMissions(save), [save]);
  const activeMission =
    effectiveMissions.find((m) => m.id === save.selectedMissionId) ?? effectiveMissions[0];

  const handleFlightComplete = useCallback(
    (result: FlightResult) => {
      setSave((prev) => {
        const completed = new Set(prev.completedMissions);
        if (result.success || result.tutorialComplete) {
          completed.add(result.missionId);
        }
        const newlyUnlockedHangar = !prev.hangarUnlocked && (result.tutorialComplete || result.success);
        const bestSink =
          !result.crashed && result.touchdownSinkMs > 0
            ? prev.bestLandingSinkMs === null
              ? result.touchdownSinkMs
              : Math.min(prev.bestLandingSinkMs, result.touchdownSinkMs)
            : prev.bestLandingSinkMs;

        // Update per-level best record for the Level Map!
        const prevRec = prev.levelRecords[result.missionId];
        const nextRecords = { ...prev.levelRecords };
        if (result.success || result.tutorialComplete) {
          const betterGrade =
            !prevRec || GRADE_RANK[result.grade] >= GRADE_RANK[prevRec.bestGrade]
              ? result.grade
              : prevRec.bestGrade;
          const betterSink =
            !result.crashed && result.touchdownSinkMs > 0
              ? prevRec?.bestSinkMs != null
                ? Math.min(prevRec.bestSinkMs, result.touchdownSinkMs)
                : result.touchdownSinkMs
              : prevRec?.bestSinkMs ?? null;
          nextRecords[result.missionId] = {
            bestGrade: betterGrade,
            bestStars: Math.max(prevRec?.bestStars ?? 0, result.stars) as 0 | 1 | 2 | 3,
            bestRings: Math.max(prevRec?.bestRings ?? 0, result.ringsCollected),
            ringsTotal: result.ringsTotal,
            bestSinkMs: betterSink,
            clears: (prevRec?.clears ?? 0) + 1,
          };
        }

        if (newlyUnlockedHangar) {
          showToast('DESIGN LAB & LEVEL 2 UNLOCKED! Tune CG & Tail or check the Level Map!');
        }

        return {
          ...prev,
          coins: prev.coins + result.totalCoins,
          totalCoinsEarned: prev.totalCoinsEarned + result.totalCoins,
          completedMissions: Array.from(completed),
          levelRecords: nextRecords,
          level1Completed: prev.level1Completed || result.tutorialComplete || result.missionId === 1,
          hangarUnlocked: prev.hangarUnlocked || result.tutorialComplete || result.success,
          flightsLogged: prev.flightsLogged + 1,
          bestLandingSinkMs: bestSink,
        };
      });
    },
    [showToast]
  );

  const handleUpdateParam = useCallback((key: ParamKey, value: number) => {
    setSave((prev) => ({
      ...prev,
      designsByClass: {
        ...prev.designsByClass,
        [prev.activeClassId]: {
          ...prev.designsByClass[prev.activeClassId],
          [key]: value,
        },
      },
    }));
  }, []);

  const handleUnlockParam = useCallback(
    (key: ParamKey) => {
      const meta = PARAM_META[key];
      setSave((prev) => {
        if (prev.paramUnlocks[key].unlocked || prev.coins < meta.unlockCost) return prev;
        showToast(`Unlocked ${meta.label}!`);
        return {
          ...prev,
          coins: prev.coins - meta.unlockCost,
          paramUnlocks: {
            ...prev.paramUnlocks,
            [key]: { ...prev.paramUnlocks[key], unlocked: true },
          },
        };
      });
    },
    [showToast]
  );

  const handleUpgradeParamRange = useCallback(
    (key: ParamKey) => {
      const meta = PARAM_META[key];
      setSave((prev) => {
        const cur = prev.paramUnlocks[key];
        if (cur.tier >= 3) return prev;
        const cost = meta.rangeUpgradeCosts[cur.tier - 1];
        if (prev.coins < cost) return prev;
        const nextTier = (cur.tier + 1) as 2 | 3;
        showToast(`${meta.label} expanded to Tier ${nextTier}/3!`);
        return {
          ...prev,
          coins: prev.coins - cost,
          paramUnlocks: {
            ...prev.paramUnlocks,
            [key]: { ...cur, tier: nextTier },
          },
        };
      });
    },
    [showToast]
  );

  const handleResetDesign = useCallback(() => {
    setSave((prev) => ({
      ...prev,
      designsByClass: {
        ...prev.designsByClass,
        [prev.activeClassId]: { ...AIRCRAFT_CLASSES[prev.activeClassId].defaultParams },
      },
    }));
    showToast('Restored factory airframe parameters.');
  }, [showToast]);

  const handleSelectOrBuyClass = useCallback(
    (classId: AircraftClassId) => {
      setSave((prev) => {
        if (prev.ownedClasses.includes(classId)) {
          return { ...prev, activeClassId: classId };
        }
        const spec = AIRCRAFT_CLASSES[classId];
        if (prev.coins < spec.purchaseCost) return prev;
        showToast(`Acquired ${spec.name} (${spec.passengers} Pax)!`);
        return {
          ...prev,
          coins: prev.coins - spec.purchaseCost,
          ownedClasses: [...prev.ownedClasses, classId],
          activeClassId: classId,
        };
      });
    },
    [showToast]
  );

  const handleCommissionAircraft = useCallback(
    (classId: AircraftClassId, routeId: string) => {
      setSave((prev) => {
        const spec = AIRCRAFT_CLASSES[classId];
        const cost = spec.purchaseCost === 0 ? 900 : Math.round(spec.purchaseCost * 0.68);
        if (!prev.ownedClasses.includes(classId) || prev.coins < cost) return prev;
        soundEngine.playUpgrade();
        const params = { ...prev.designsByClass[classId] };
        const metrics = computeAeroMetrics(classId, params, prev.adminOverrides);
        const route = AIRLINE_ROUTES.find((r) => r.id === routeId) ?? AIRLINE_ROUTES[0];
        const coinsPerMission = Math.round(
          route.baseYield * (spec.passengers / 14) * (0.55 + (metrics.overallScore / 100) * 0.95)
        );
        const callsign = `${prev.airlineName.slice(0, 3).toUpperCase()}-${101 + prev.fleet.length}`;
        showToast(`Commissioned ${callsign} (${spec.code}) onto ${route.name}!`);
        return {
          ...prev,
          coins: prev.coins - cost,
          fleet: [
            ...prev.fleet,
            {
              id: `unit_${Date.now()}_${prev.fleet.length}`,
              callsign,
              classId,
              routeId,
              params,
              upgradeLevel: 1,
              coinsPerMission,
              efficiencyScore: metrics.efficiencyScore,
              handlingScore: metrics.handlingScore,
            },
          ],
        };
      });
    },
    [showToast]
  );

  const handleCollectVault = useCallback(() => {
    setSave((prev) => {
      if (prev.airlineVaultCoins <= 0) return prev;
      const amt = prev.airlineVaultCoins;
      showToast(`Collected +$${amt.toLocaleString()} from Airline Coin Vault!`);
      return {
        ...prev,
        coins: prev.coins + amt,
        totalCoinsEarned: prev.totalCoinsEarned + amt,
        airlineVaultCoins: 0,
      };
    });
  }, [showToast]);

  const handleAssignRoute = useCallback((unitId: string, routeId: string) => {
    setSave((prev) => {
      const route = AIRLINE_ROUTES.find((r) => r.id === routeId) ?? AIRLINE_ROUTES[0];
      return {
        ...prev,
        fleet: prev.fleet.map((u) => {
          if (u.id !== unitId) return u;
          const spec = AIRCRAFT_CLASSES[u.classId];
          const metrics = computeAeroMetrics(u.classId, u.params, prev.adminOverrides);
          const lvlMult = 1 + (u.upgradeLevel - 1) * 0.22;
          const coinsPerMission = Math.round(
            route.baseYield *
              (spec.passengers / 14) *
              (0.55 + (metrics.overallScore / 100) * 0.95) *
              lvlMult
          );
          return { ...u, routeId, coinsPerMission };
        }),
      };
    });
  }, []);

  const handleSyncUnitBlueprint = useCallback(
    (unitId: string) => {
      const syncCost = 220;
      setSave((prev) => {
        if (prev.coins < syncCost) return prev;
        soundEngine.playUpgrade();
        showToast('Fleet aircraft retrofitted with latest Design Lab blueprint!');
        return {
          ...prev,
          coins: prev.coins - syncCost,
          fleet: prev.fleet.map((u) => {
            if (u.id !== unitId) return u;
            const latestParams = { ...prev.designsByClass[u.classId] };
            const spec = AIRCRAFT_CLASSES[u.classId];
            const route = AIRLINE_ROUTES.find((r) => r.id === u.routeId) ?? AIRLINE_ROUTES[0];
            const metrics = computeAeroMetrics(u.classId, latestParams, prev.adminOverrides);
            const lvlMult = 1 + (u.upgradeLevel - 1) * 0.22;
            return {
              ...u,
              params: latestParams,
              efficiencyScore: metrics.efficiencyScore,
              handlingScore: metrics.handlingScore,
              coinsPerMission: Math.round(
                route.baseYield *
                  (spec.passengers / 14) *
                  (0.55 + (metrics.overallScore / 100) * 0.95) *
                  lvlMult
              ),
            };
          }),
        };
      });
    },
    [showToast]
  );

  const handleUpgradeUnit = useCallback(
    (unitId: string) => {
      setSave((prev) => {
        const target = prev.fleet.find((u) => u.id === unitId);
        if (!target || target.upgradeLevel >= 5) return prev;
        const cost = 650 * target.upgradeLevel;
        if (prev.coins < cost) return prev;
        soundEngine.playUpgrade();
        showToast(`${target.callsign} upgraded to Level ${target.upgradeLevel + 1}!`);
        return {
          ...prev,
          coins: prev.coins - cost,
          fleet: prev.fleet.map((u) => {
            if (u.id !== unitId) return u;
            const nextLvl = u.upgradeLevel + 1;
            const spec = AIRCRAFT_CLASSES[u.classId];
            const route = AIRLINE_ROUTES.find((r) => r.id === u.routeId) ?? AIRLINE_ROUTES[0];
            const metrics = computeAeroMetrics(u.classId, u.params, prev.adminOverrides);
            const lvlMult = 1 + (nextLvl - 1) * 0.22;
            return {
              ...u,
              upgradeLevel: nextLvl,
              coinsPerMission: Math.round(
                route.baseYield *
                  (spec.passengers / 14) *
                  (0.55 + (metrics.overallScore / 100) * 0.95) *
                  lvlMult
              ),
            };
          }),
        };
      });
    },
    [showToast]
  );

  const handleSignContract = useCallback(
    (contractId: string) => {
      const c = AVIATION_CONTRACTS.find((x) => x.id === contractId);
      if (!c) return;
      setSave((prev) => {
        if (prev.signedContracts.includes(contractId) || prev.coins < c.signCost) return prev;
        soundEngine.playUpgrade();
        showToast(`Signed ${c.name} — ${c.effectSummary}!`);
        return {
          ...prev,
          coins: prev.coins - c.signCost,
          signedContracts: [...prev.signedContracts, contractId],
        };
      });
    },
    [showToast]
  );

  const handleUpdateOverrides = useCallback((patch: Partial<AdminOverrides>) => {
    setSave((prev) => ({
      ...prev,
      hangarUnlocked: prev.hangarUnlocked || Boolean(patch.unlockAllParams),
      adminOverrides: { ...prev.adminOverrides, ...patch },
    }));
  }, []);

  const handleSaveCustomMissions = useCallback(
    (nextMissions: MissionSpec[]) => {
      setSave((prev) => ({
        ...prev,
        customMissions: nextMissions,
      }));
    },
    []
  );

  const canOpenLab = save.hangarUnlocked || save.adminOverrides.unlockAllParams;
  const fleetIncomePerMission = computeFleetMissionIncome(save);
  const contractMult = computeContractBonuses(save).flightMult;
  const showTopBar = activeTab !== 'flight' && activeTab !== 'admin' && activeTab !== 'editor';

  return (
    <div className={`app-shell ${activeTab === 'flight' ? 'mode-flight' : 'mode-lab'}`}>
      {showTopBar && (
        <header className="top-nav-bar">
          <div className="brand-block">
            <span className="brand-title">AEROCRAFT LAB</span>
            <span className="brand-sub">// v{GAME_VERSION}</span>
          </div>

          <nav className="nav-tabs" aria-label="Main Navigation">
            <button
              id="tab-map"
              className={`nav-tab ${activeTab === 'map' ? 'active' : ''}`}
              onClick={() => {
                soundEngine.playUiClick();
                navigateTab('map');
              }}
              title="Level & Route Map"
            >
              <MapIcon size={14} />
              <span>MAP</span>
            </button>
            <button
              id="tab-design"
              className={`nav-tab ${activeTab === 'design' ? 'active' : ''}`}
              disabled={!canOpenLab}
              onClick={() => {
                soundEngine.playUiClick();
                navigateTab('design');
              }}
              title={canOpenLab ? 'Aircraft Design Lab' : 'Complete Level 1 to unlock Design Lab'}
            >
              {canOpenLab ? <Sliders size={14} /> : <Lock size={13} />}
              <span>DESIGN</span>
            </button>
            <button
              id="tab-fleet"
              className={`nav-tab ${activeTab === 'fleet' ? 'active' : ''} ${
                save.airlineVaultCoins > 0 ? 'has-vault' : ''
              }`}
              disabled={!canOpenLab}
              onClick={() => {
                soundEngine.playUiClick();
                navigateTab('fleet');
              }}
              title={canOpenLab ? 'Airline Fleet Operations' : 'Complete Level 1 to unlock Fleet'}
            >
              {canOpenLab ? <Building2 size={14} /> : <Lock size={13} />}
              <span>FLEET</span>
              {save.airlineVaultCoins > 0 ? (
                <em className="tab-count vault-badge">+$</em>
              ) : (
                save.fleet.length > 0 && <em className="tab-count">{save.fleet.length}</em>
              )}
            </button>
            <button
              id="tab-contracts"
              className={`nav-tab ${activeTab === 'contracts' ? 'active' : ''}`}
              disabled={!canOpenLab}
              onClick={() => {
                soundEngine.playUiClick();
                navigateTab('contracts');
              }}
              title={canOpenLab ? 'Aviation Contracts' : 'Complete Level 1 to unlock Contracts'}
            >
              {canOpenLab ? <FileSignature size={14} /> : <Lock size={13} />}
              <span>DEALS</span>
              {save.signedContracts.length > 0 && (
                <em className="tab-count">{save.signedContracts.length}</em>
              )}
            </button>
          </nav>

          <div className="nav-right-cluster">
            <div className="nav-coins-box">
              <Coins size={16} className="icon-gold" />
              <div>
                <strong>${save.coins.toLocaleString()}</strong>
                <span>
                  COINS
                  {fleetIncomePerMission > 0
                    ? ` • +${fleetIncomePerMission}/FLT`
                    : contractMult > 1
                      ? ` • ${contractMult.toFixed(2)}×`
                      : ''}
                </span>
              </div>
            </div>

            <button
              id="btn-test-flight"
              className="btn-test-flight"
              onClick={() => {
                soundEngine.playUiClick();
                navigateTab('flight');
              }}
            >
              <span>FLY NOW</span>
              <ArrowRight size={16} />
            </button>
          </div>
        </header>
      )}

      <main className="main-stage">
        {activeTab === 'map' && (
          <MapScreen
            save={save}
            missions={effectiveMissions}
            onLaunchMission={(missionId) => {
              setSave((prev) => ({ ...prev, selectedMissionId: missionId }));
              navigateTab('flight');
            }}
            onNavigate={navigateTab}
          />
        )}

        {activeTab === 'flight' && (
          <FlightScreen
            save={save}
            missions={effectiveMissions}
            mission={activeMission}
            onSelectMission={(id) => setSave((prev) => ({ ...prev, selectedMissionId: id }))}
            onFlightComplete={handleFlightComplete}
            onNavigate={navigateTab}
          />
        )}

        {activeTab === 'design' && (
          <DesignScreen
            save={save}
            onUpdateParam={handleUpdateParam}
            onUnlockParam={handleUnlockParam}
            onUpgradeParamRange={handleUpgradeParamRange}
            onResetDesign={handleResetDesign}
            onSelectOrBuyClass={handleSelectOrBuyClass}
            onLaunchFlight={() => navigateTab('flight')}
          />
        )}

        {activeTab === 'fleet' && (
          <FleetScreen
            save={save}
            onRenameAirline={(name) => setSave((prev) => ({ ...prev, airlineName: name }))}
            onCommissionAircraft={handleCommissionAircraft}
            onAssignRoute={handleAssignRoute}
            onSyncUnitBlueprint={handleSyncUnitBlueprint}
            onUpgradeUnit={handleUpgradeUnit}
            onCollectVault={handleCollectVault}
          />
        )}

        {activeTab === 'contracts' && (
          <ContractsScreen save={save} onSignContract={handleSignContract} />
        )}

        {activeTab === 'admin' && (
          <AdminPanel
            save={save}
            onUpdateOverrides={handleUpdateOverrides}
            onGrantTestCoins={(amt) => {
              soundEngine.playCoinCollect();
              setSave((prev) => ({
                ...prev,
                coins: prev.coins + amt,
                totalCoinsEarned: prev.totalCoinsEarned + amt,
              }));
              showToast(`Granted +${amt.toLocaleString()} test Coins.`);
            }}
            onUnlockAllAircraft={() => {
              soundEngine.playUpgrade();
              setSave((prev) => ({
                ...prev,
                hangarUnlocked: true,
                ownedClasses: [...AIRCRAFT_CLASS_ORDER],
              }));
              showToast('All 4 aircraft classes unlocked in Hangar!');
            }}
            onResetSave={() => {
              const fresh = resetGameSave();
              setSave(fresh);
              navigateTab('flight');
              showToast('Game save reset to Level 1 factory state.');
            }}
            onOpenEditor={() => navigateTab('editor')}
            onExitHidden={() => navigateTab('flight')}
          />
        )}

        {activeTab === 'editor' && (
          <LevelEditor
            missions={effectiveMissions}
            onSaveMissions={handleSaveCustomMissions}
            onPlaytestMission={(id) => {
              setSave((prev) => ({ ...prev, selectedMissionId: id }));
              navigateTab('flight');
              showToast(`Playtesting Level #${id}!`);
            }}
            onOpenAdmin={() => navigateTab('admin')}
            onExitHidden={() => navigateTab('flight')}
          />
        )}
      </main>

      {toast && <div className="cyber-toast">{toast}</div>}
    </div>
  );
};
