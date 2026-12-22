import React, { useMemo } from 'react';
import { CheckCircle2, FileSignature, Lock, Sparkles } from 'lucide-react';
import { AviationContract, GameSaveState } from '../types/game';
import { AVIATION_CONTRACTS } from '../sim/aircraftCatalog';
import { computeAeroMetrics } from '../sim/flightDynamics';
import { computeContractBonuses } from '../sim/flightEngine';

interface ContractsScreenProps {
  save: GameSaveState;
  onSignContract: (contractId: string) => void;
}

export const ContractsScreen: React.FC<ContractsScreenProps> = ({ save, onSignContract }) => {
  const activeMetrics = useMemo(
    () =>
      computeAeroMetrics(
        save.activeClassId,
        save.designsByClass[save.activeClassId],
        save.adminOverrides
      ),
    [save.activeClassId, save.designsByClass, save.adminOverrides]
  );

  const bonuses = useMemo(() => computeContractBonuses(save), [save]);

  const checkEligibility = (c: AviationContract): { met: boolean; reason?: string } => {
    if (c.minCompletedMissions && save.completedMissions.length < c.minCompletedMissions) {
      return { met: false, reason: `Complete ${c.minCompletedMissions}+ mission(s)` };
    }
    if (c.minHandlingScore && activeMetrics.handlingScore < c.minHandlingScore) {
      return {
        met: false,
        reason: `Handling Score ${activeMetrics.handlingScore}/${c.minHandlingScore}`,
      };
    }
    if (c.minEfficiencyScore && activeMetrics.efficiencyScore < c.minEfficiencyScore) {
      return {
        met: false,
        reason: `Efficiency Score ${activeMetrics.efficiencyScore}/${c.minEfficiencyScore}`,
      };
    }
    if (c.minFleetSize && save.fleet.length < c.minFleetSize) {
      return { met: false, reason: `Fleet Size ${save.fleet.length}/${c.minFleetSize}` };
    }
    return { met: true };
  };

  return (
    <div className="tycoon-page">
      <div className="tycoon-hero-bar">
        <div className="airline-identity">
          <div className="airline-emblem">
            <FileSignature size={24} className="text-cyan" />
          </div>
          <div>
            <span className="admin-kicker">STRATEGIC AVIATION PARTNERSHIPS</span>
            <h2>CONTRACTS & PROFITABILITY AGREEMENTS</h2>
          </div>
        </div>

        <div className="tycoon-kpi-row">
          <div className="kpi-box">
            <span>SIGNED DEALS</span>
            <strong className="text-lime">
              {save.signedContracts.length} / {AVIATION_CONTRACTS.length}
            </strong>
          </div>
          <div className="kpi-box">
            <span>MISSION PAYOUT MULT</span>
            <strong className="text-cyan">{bonuses.flightMult.toFixed(2)}×</strong>
          </div>
          <div className="kpi-box">
            <span>FUEL COST SAVINGS</span>
            <strong className="text-amber">-{Math.round(bonuses.fuelSave * 100)}%</strong>
          </div>
        </div>
      </div>

      <div className="contracts-grid">
        {AVIATION_CONTRACTS.map((c) => {
          const signed = save.signedContracts.includes(c.id);
          const elig = checkEligibility(c);
          const canSign = !signed && elig.met && save.coins >= c.signCost;

          return (
            <div key={c.id} className={`contract-card ${signed ? 'signed' : elig.met ? 'ready' : 'locked'}`}>
              <div className="contract-top">
                <div>
                  <span className="contract-partner">{c.partner.toUpperCase()}</span>
                  <h3>{c.name}</h3>
                </div>
                {signed ? (
                  <span className="chart-status-pill pill-lime">
                    <CheckCircle2 size={12} /> ACTIVE
                  </span>
                ) : elig.met ? (
                  <span className="chart-status-pill pill-cyan">ELIGIBLE</span>
                ) : (
                  <span className="chart-status-pill pill-coral">
                    <Lock size={11} /> LOCKED
                  </span>
                )}
              </div>

              <p className="contract-desc">{c.description}</p>

              <div className="contract-effect">
                <Sparkles size={14} className="text-lime" />
                <span>{c.effectSummary}</span>
              </div>

              <div className="contract-req-row">
                <span>Requirement: <strong>{c.requirementText}</strong></span>
                {!signed && !elig.met && <em className="text-coral">{elig.reason}</em>}
              </div>

              <button
                id={`btn-contract-${c.id}`}
                className={
                  signed
                    ? 'btn-cyber-outline full-w active-lime'
                    : canSign
                      ? 'btn-cyber-lime full-w'
                      : 'btn-cyber-outline full-w'
                }
                disabled={signed || !canSign}
                onClick={() => onSignContract(c.id)}
              >
                {signed
                  ? 'AGREEMENT SIGNED & ACTIVE'
                  : !elig.met
                    ? 'REQUIREMENTS NOT MET'
                    : `SIGN AGREEMENT — $${c.signCost.toLocaleString()} COINS`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
