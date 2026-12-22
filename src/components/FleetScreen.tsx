import React, { useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  Building2,
  Coins,
  Plane,
  Plus,
  RefreshCw,
  Route,
  TrendingUp,
} from 'lucide-react';
import { AircraftClassId, GameSaveState } from '../types/game';
import {
  AIRCRAFT_CLASSES,
  AIRCRAFT_CLASS_ORDER,
  AIRLINE_ROUTES,
} from '../sim/aircraftCatalog';
import { computeAeroMetrics } from '../sim/flightDynamics';
import { computeContractBonuses, computeFleetMissionIncome } from '../sim/flightEngine';

import { soundEngine } from '../audio/soundEngine';

interface FleetScreenProps {
  save: GameSaveState;
  onRenameAirline: (name: string) => void;
  onCommissionAircraft: (classId: AircraftClassId, routeId: string) => void;
  onAssignRoute: (unitId: string, routeId: string) => void;
  onSyncUnitBlueprint: (unitId: string) => void;
  onUpgradeUnit: (unitId: string) => void;
  onCollectVault: () => void;
}

export const FleetScreen: React.FC<FleetScreenProps> = ({
  save,
  onRenameAirline,
  onCommissionAircraft,
  onAssignRoute,
  onSyncUnitBlueprint,
  onUpgradeUnit,
  onCollectVault,
}) => {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(save.airlineName);
  const [commissionRoute, setCommissionRoute] = useState(AIRLINE_ROUTES[0].id);

  const bonuses = useMemo(() => computeContractBonuses(save), [save]);
  const totalMissionIncome = useMemo(() => computeFleetMissionIncome(save), [save]);

  const classCommissionCost = (cid: AircraftClassId) => {
    const base = AIRCRAFT_CLASSES[cid].purchaseCost;
    return base === 0 ? 900 : Math.round(base * 0.68);
  };

  return (
    <div className="tycoon-page">
      {/* AIRLINE HQ HEADER */}
      <div className="tycoon-hero-bar">
        <div className="airline-identity">
          <div className="airline-emblem">
            <Building2 size={24} className="text-lime" />
          </div>
          <div>
            <span className="admin-kicker">COMMERCIAL AIRLINE OPERATIONS HQ</span>
            {editingName ? (
              <form
                className="airline-rename-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (draftName.trim()) onRenameAirline(draftName.trim().toUpperCase());
                  setEditingName(false);
                }}
              >
                <input
                  type="text"
                  value={draftName}
                  maxLength={24}
                  onChange={(e) => setDraftName(e.target.value)}
                  autoFocus
                />
                <button type="submit" className="btn-cyber-lime small">
                  SAVE
                </button>
              </form>
            ) : (
              <div className="airline-name-row">
                <h2>{save.airlineName}</h2>
                <button
                  className="btn-micro-ghost"
                  onClick={() => {
                    setDraftName(save.airlineName);
                    setEditingName(true);
                  }}
                >
                  RENAME
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="tycoon-kpi-row">
          <div className="kpi-box">
            <span>ACTIVE FLEET</span>
            <strong className="text-cyan">{save.fleet.length} AIRCRAFT</strong>
          </div>
          <div className="kpi-box">
            <span>PER-FLIGHT FLEET PAYOUT</span>
            <strong className="text-lime">+{totalMissionIncome.toLocaleString()}</strong>
          </div>
          <button
            id="btn-collect-vault"
            className={`vault-collect-btn ${save.airlineVaultCoins > 0 ? 'ready' : ''}`}
            disabled={save.airlineVaultCoins <= 0}
            onClick={() => {
              soundEngine.playCoinCollect();
              onCollectVault();
            }}
          >
            <Coins size={18} className="icon-gold" />
            <div>
              <span>PASSIVE VAULT</span>
              <strong>
                {save.airlineVaultCoins > 0
                  ? `COLLECT +$${save.airlineVaultCoins.toLocaleString()}`
                  : '$0 (FILLING...)'}
              </strong>
            </div>
          </button>
        </div>
      </div>

      {/* COMMISSION NEW FLEET AIRCRAFT */}
      <section className="tycoon-section">
        <div className="section-title-row">
          <div>
            <h3>
              <Plus size={16} className="text-lime" /> COMMISSION NEW FLEET UNIT
            </h3>
            <p>
              Manufacture commercial units built from your current optimized Design Lab blueprint. Higher
              Handling & Efficiency scores directly multiply route profits!
            </p>
          </div>
          <div className="route-picker-inline">
            <Route size={14} className="text-cyan" />
            <span>Initial Route:</span>
            <select
              value={commissionRoute}
              onChange={(e) => setCommissionRoute(e.target.value)}
              className="mini-select"
            >
              {AIRLINE_ROUTES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.from}→{r.to})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="commission-grid">
          {AIRCRAFT_CLASS_ORDER.map((cid) => {
            const spec = AIRCRAFT_CLASSES[cid];
            const owned = save.ownedClasses.includes(cid);
            const cost = classCommissionCost(cid);
            const metrics = computeAeroMetrics(cid, save.designsByClass[cid], save.adminOverrides);
            const route = AIRLINE_ROUTES.find((r) => r.id === commissionRoute) ?? AIRLINE_ROUTES[0];
            const estYield = Math.round(
              route.baseYield *
                (spec.passengers / 14) *
                (0.55 + (metrics.overallScore / 100) * 0.95) *
                bonuses.fleetMult
            );
            const canBuy = owned && save.coins >= cost;

            return (
              <div key={cid} className={`commission-card ${owned ? '' : 'locked-class'}`}>
                <div className="comm-head">
                  <div>
                    <span className="comm-code">{spec.code}</span>
                    <h4>{spec.name}</h4>
                  </div>
                  <span className="pax-pill">{spec.passengers} PAX</span>
                </div>
                <div className="comm-metrics">
                  <span>Blueprint Opt Score: <strong>{metrics.overallScore}/100</strong></span>
                  <span>L/D Max: <strong>{metrics.ldMax.toFixed(1)}</strong></span>
                  <span>Est. Yield / Flight: <strong className="text-lime">+{estYield.toLocaleString()}</strong></span>
                </div>
                <button
                  id={`btn-commission-${cid}`}
                  className={canBuy ? 'btn-cyber-lime full-w' : 'btn-cyber-outline full-w'}
                  disabled={!canBuy}
                  onClick={() => onCommissionAircraft(cid, commissionRoute)}
                >
                  <Plane size={14} />
                  <span>
                    {!owned
                      ? 'BUY AIRFRAME IN DESIGN LAB FIRST'
                      : `COMMISSION UNIT — $${cost.toLocaleString()}`}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* ACTIVE AIRLINE FLEET ROSTER */}
      <section className="tycoon-section">
        <div className="section-title-row">
          <h3>
            <TrendingUp size={16} className="text-cyan" /> ACTIVE COMMERCIAL FLEET ({save.fleet.length})
          </h3>
          <span className="fleet-passive-hint">
            Fleet units generate Coins automatically after every flight AND every 10 seconds in real time.
          </span>
        </div>

        {save.fleet.length === 0 ? (
          <div className="empty-fleet-box">
            <Plane size={30} className="text-cyan" />
            <h4>No Fleet Aircraft Commissioned Yet</h4>
            <p>
              Earn Coins from flight missions and commission your first <strong>Coast-Air CX-04</strong>{' '}
              above to launch commercial routes and unlock high-tier Aviation Contracts!
            </p>
          </div>
        ) : (
          <div className="fleet-roster-grid">
            {save.fleet.map((unit) => {
              const spec = AIRCRAFT_CLASSES[unit.classId];
              const latestMetrics = computeAeroMetrics(
                unit.classId,
                save.designsByClass[unit.classId],
                save.adminOverrides
              );
              const upgradeCost = 650 * unit.upgradeLevel;
              const syncCost = 220;
              const canUpgrade = unit.upgradeLevel < 5 && save.coins >= upgradeCost;
              const canSync = save.coins >= syncCost;

              return (
                <div key={unit.id} className="fleet-unit-card">
                  <div className="unit-head">
                    <div>
                      <span className="unit-callsign">{unit.callsign}</span>
                      <h4>
                        {spec.name} <em className="unit-lvl">LV.{unit.upgradeLevel}</em>
                      </h4>
                    </div>
                    <div className="unit-yield-badge">
                      <Coins size={13} />
                      <span>+{Math.round(unit.coinsPerMission * bonuses.fleetMult).toLocaleString()} / FLT</span>
                    </div>
                  </div>

                  <div className="unit-route-row">
                    <span>Assigned Route:</span>
                    <select
                      className="mini-select"
                      value={unit.routeId}
                      onChange={(e) => onAssignRoute(unit.id, e.target.value)}
                    >
                      {AIRLINE_ROUTES.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.from}→{r.to}) • {r.demandTag}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="unit-stats-row">
                    <span>Handling: <strong className="text-lime">{unit.handlingScore}</strong></span>
                    <span>Efficiency: <strong className="text-cyan">{unit.efficiencyScore}</strong></span>
                    <span>Latest Lab Opt: <strong>{latestMetrics.overallScore}</strong></span>
                  </div>

                  <div className="unit-actions">
                    <button
                      className="btn-cyber-outline small"
                      disabled={!canSync}
                      onClick={() => onSyncUnitBlueprint(unit.id)}
                      title="Retrofit this plane with your latest Design Lab parameters"
                    >
                      <RefreshCw size={12} />
                      <span>RETROFIT LAB SPEC (${syncCost})</span>
                    </button>
                    <button
                      className={`btn-cyber-lime small ${!canUpgrade ? 'disabled' : ''}`}
                      disabled={!canUpgrade}
                      onClick={() => onUpgradeUnit(unit.id)}
                    >
                      <ArrowUpCircle size={12} />
                      <span>
                        {unit.upgradeLevel >= 5
                          ? 'MAXED LV.5'
                          : `UPGRADE LV.${unit.upgradeLevel + 1} ($${upgradeCost.toLocaleString()})`}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
