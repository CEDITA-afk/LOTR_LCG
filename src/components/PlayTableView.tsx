import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Compass,
  Copy,
  Crown,
  Flame,
  HelpCircle,
  Layers,
  MessageSquare,
  ScrollText,
  Send,
  Shield,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  CardDefinition,
  CardInstance,
  EffectiveStats,
  GameAction,
  GameState,
  LegalAction,
} from '../engine/types';
import type { RoomPublicState } from '../shared/multiplayerTypes';
import { getLegalActions, PHASE_LIST } from '../engine/gameEngine';
import {
  getAttachmentsOn,
  getEffectiveStats,
  getTotalQuestWillpower,
  getTotalStagingThreat,
} from '../engine/stats';
import { getPlayerHand } from '../engine/primitives';
import { getScenarioPhaseRules, isObjectiveGuarded } from '../engine/scenarioRules';
import { CardVisual } from './CardVisual';
import { HandFan } from './HandFan';
import { TargetingArrow } from './TargetingArrow';
import { PendingChoiceOverlay } from './PendingChoiceOverlay';
import { VictoryModal } from './VictoryModal';
import { soundFx } from '../utils/soundFx';
import { getCardFaq, PHASE_RULES } from '../data/rulesAndFaq';
import { RuleTooltip, useTooltips } from './RuleTooltip';

interface PlayTableViewProps {
  state: GameState;
  scanMap: Record<string, string>;
  onDispatch: (action: GameAction) => void;
  onHoverCard: (def: CardDefinition | null, inst?: CardInstance, stats?: EffectiveStats) => void;
  onPlayAgain: () => void;
  onReturnLobby: () => void;
  onOpenRules: () => void;
  onlineRoom?: RoomPublicState | null;
  localPlayerId?: string | null;
  onSendChat?: (text: string) => void;
}

const STEP_LABELS: Record<GameState['step'], string> = {
  mulligan: 'Opening Mulligan',
  resource_action: 'Resource Window',
  planning_action: 'Play Allies & Attachments',
  quest_commit: 'Commit Characters to Quest',
  quest_action_after_commit: 'Action Window (Pre-Staging)',
  quest_staging: 'Revealing Encounter Cards',
  quest_action_after_staging: 'Action Window (Pre-Resolution)',
  quest_resolution: 'Quest Resolution',
  travel_choice: 'Choose Active Location',
  travel_action: 'Travel Action Window',
  encounter_optional: 'Optional Engagement',
  encounter_checks: 'Engagement Checks',
  encounter_action: 'Encounter Action Window',
  combat_deal_shadows: 'Dealing Shadow Cards',
  combat_enemy_select: 'Select Attacking Enemy',
  combat_enemy_defend: 'Declare Defender or Take Undefended',
  combat_enemy_shadow: 'Resolving Shadow Cards',
  combat_enemy_damage: 'Assigning Combat Damage',
  combat_player_action_before_attacks: 'Action Window (Before Player Attacks)',
  combat_player_attack_select_enemy: 'Select Enemy to Attack',
  combat_player_attack_select_attackers: 'Select Attackers & Confirm',
  combat_player_attack_resolve: 'Resolving Player Attack',
  combat_end_action: 'End of Combat Window',
  refresh_action: 'End of Round Window',
  game_over: 'Match Complete',
};

export const PlayTableView: React.FC<PlayTableViewProps> = ({
  state,
  scanMap,
  onDispatch,
  onHoverCard,
  onPlayAgain,
  onReturnLobby,
  onOpenRules,
  onlineRoom,
  localPlayerId,
  onSendChat,
}) => {
  const { tooltipsEnabled, toggleTooltips } = useTooltips();
  const isOnline = Boolean(onlineRoom && localPlayerId);
  const priorityPlayerId = state.pendingChoice?.playerId ?? state.activePlayerId;
  const [viewingPlayerId, setViewingPlayerId] = useState<string>(
    localPlayerId ?? priorityPlayerId
  );
  const [targetingCard, setTargetingCard] = useState<{
    instanceId: string;
    validTargetIds: Set<string>;
    origin: { x: number; y: number };
  } | null>(null);
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [discardViewer, setDiscardViewer] = useState<'player' | 'encounter' | null>(null);
  const [muted, setMuted] = useState(soundFx.muted);
  const logEndRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const canActAsViewingPlayer = !isOnline || viewingPlayerId === localPlayerId;
  const isMyPendingChoice =
    Boolean(state.pendingChoice) &&
    (!isOnline || state.pendingChoice?.playerId === localPlayerId);
  const isMyTopCardModal =
    Boolean(state.revealedTopCardModal) &&
    (!isOnline || state.activePlayerId === localPlayerId || state.firstPlayerId === localPlayerId);

  // Local mode: auto-follow priority player; Online mode: stay on your own seat (clear targeting on step change)
  useEffect(() => {
    if (!isOnline) {
      setViewingPlayerId(priorityPlayerId);
    } else if (localPlayerId && !state.players[viewingPlayerId]) {
      setViewingPlayerId(localPlayerId);
    }
    setTargetingCard(null);
  }, [isOnline, localPlayerId, priorityPlayerId, state.step, state.pendingChoice?.id, state.players, viewingPlayerId]);

  // Auto-scroll game log & table chat
  useEffect(() => {
    if (logOpen) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [state.log.length, logOpen]);

  useEffect(() => {
    if (chatOpen) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [onlineRoom?.chat.length, chatOpen]);

  // Victory / Defeat sound trigger
  useEffect(() => {
    if (state.gameOver) {
      if (state.gameOver.victory) soundFx.victory();
      else soundFx.defeat();
    }
  }, [state.gameOver]);

  const legalActions = useMemo(
    () => (canActAsViewingPlayer ? getLegalActions(state, viewingPlayerId) : []),
    [state, viewingPlayerId, canActAsViewingPlayer]
  );

  const playableHandMap = useMemo(() => {
    const map = new Map<string, LegalAction>();
    for (const la of legalActions) {
      if (la.action.type === 'PLAY_CARD' && la.sourceInstanceId) {
        map.set(la.sourceInstanceId, la);
      }
    }
    return map;
  }, [legalActions]);

  const abilityByInstance = useMemo(() => {
    const map = new Map<string, LegalAction>();
    for (const la of legalActions) {
      if (la.action.type === 'ACTIVATE_ABILITY' && la.sourceInstanceId) {
        map.set(la.sourceInstanceId, la);
      }
    }
    return map;
  }, [legalActions]);

  // Board targetable IDs (either from PendingChoice, manual attachment targeting, or current step)
  const boardTargetIds = useMemo(() => {
    const set = new Set<string>();
    if (targetingCard) {
      targetingCard.validTargetIds.forEach((id) => set.add(id));
      return set;
    }
    if (state.pendingChoice && isMyPendingChoice) {
      for (const opt of state.pendingChoice.options) {
        if (opt.targetInstanceId && !opt.disabled) set.add(opt.targetInstanceId);
      }
      return set;
    }
    for (const la of legalActions) {
      if (
        la.sourceInstanceId &&
        (la.action.type === 'TOGGLE_QUEST_COMMIT' ||
          la.action.type === 'OPTIONAL_ENGAGE' ||
          la.action.type === 'SELECT_ATTACKING_ENEMY' ||
          la.action.type === 'DECLARE_DEFENDER' ||
          la.action.type === 'SELECT_ATTACK_TARGET' ||
          la.action.type === 'TOGGLE_ATTACKER')
      ) {
        set.add(la.sourceInstanceId);
      }
    }
    return set;
  }, [targetingCard, state.pendingChoice, legalActions]);

  const viewingPlayer = state.players[viewingPlayerId] ?? state.players[state.playerOrder[0]];
  const viewingHand = useMemo(
    () => getPlayerHand(state, viewingPlayer.id),
    [state, viewingPlayer.id]
  );

  const playerDeckCount = useMemo(
    () =>
      Object.values(state.cards).filter(
        (c) => c.ownerId === viewingPlayer.id && c.zone === 'deck'
      ).length,
    [state.cards, viewingPlayer.id]
  );

  const playerDiscardCards = useMemo(
    () =>
      Object.values(state.cards).filter(
        (c) => c.ownerId === viewingPlayer.id && c.zone === 'discard'
      ),
    [state.cards, viewingPlayer.id]
  );

  const playerHeroes = useMemo(
    () =>
      Object.values(state.cards).filter(
        (c) =>
          c.controllerId === viewingPlayer.id &&
          c.zone === 'play' &&
          state.catalog[c.cardCode]?.type === 'Hero'
      ),
    [state.cards, state.catalog, viewingPlayer.id]
  );

  const playerAllies = useMemo(
    () =>
      Object.values(state.cards).filter(
        (c) =>
          c.controllerId === viewingPlayer.id &&
          c.zone === 'play' &&
          (state.catalog[c.cardCode]?.type === 'Ally' || Boolean(c.isObjectiveAlly))
      ),
    [state.cards, state.catalog, viewingPlayer.id]
  );

  const engagedEnemies = useMemo(
    () =>
      Object.values(state.cards).filter(
        (c) =>
          c.zone === 'engaged' &&
          c.engagedPlayerId === viewingPlayer.id &&
          (state.catalog[c.cardCode]?.type === 'Enemy' || Boolean(c.isOrcGuard))
      ),
    [state.cards, state.catalog, viewingPlayer.id]
  );

  const otherEngagedEnemies = useMemo(
    () =>
      Object.values(state.cards).filter(
        (c) =>
          c.zone === 'engaged' &&
          c.engagedPlayerId !== viewingPlayer.id &&
          (state.catalog[c.cardCode]?.type === 'Enemy' || Boolean(c.isOrcGuard))
      ),
    [state.cards, state.catalog, viewingPlayer.id]
  );

  const currentQuestCode = state.questDeck[state.currentQuestIndex];
  const currentQuestDef = state.catalog[currentQuestCode];
  const activeLocation = state.activeLocationId ? state.cards[state.activeLocationId] : null;
  const stagingCards = state.stagingAreaIds
    .map((id) => state.cards[id])
    .filter((c): c is CardInstance => Boolean(c));

  const totalQuestWP = getTotalQuestWillpower(state);
  const totalStagingThreat = getTotalStagingThreat(state);
  const phaseRules = useMemo(() => getScenarioPhaseRules(state), [state]);
  const questStatLabel =
    phaseRules.questStatMode === 'attack'
      ? 'BATTLE ATK'
      : phaseRules.questStatMode === 'defense'
      ? 'SIEGE DEF'
      : 'WP';
  const questTimeTokens =
    typeof state.scenarioFlags?.questTimeTokens === 'number'
      ? state.scenarioFlags.questTimeTokens
      : null;

  const dispatchWithSound = (action: GameAction) => {
    if (action.type === 'PLAY_CARD') soundFx.playCard();
    else if (action.type === 'CONFIRM_QUEST_COMMIT') soundFx.commitQuest();
    else if (action.type === 'CONFIRM_ATTACK' || action.type === 'DECLARE_UNDEFENDED')
      soundFx.combatHit();
    else if (action.type === 'PASS_ACTION_WINDOW' || action.type === 'PASS_OPTIONAL_ENGAGE')
      soundFx.phaseAdvance();
    onDispatch(action);
  };

  // Click handler for hand cards (supports click-to-play & attachment targeting arrow)
  const handleHandCardClick = (inst: CardInstance, e: React.MouseEvent) => {
    const la = playableHandMap.get(inst.instanceId);
    if (!la) return;

    if (la.requiresTarget && la.validTargetIds && la.validTargetIds.length > 1) {
      if (targetingCard?.instanceId === inst.instanceId) {
        setTargetingCard(null);
      } else {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        setTargetingCard({
          instanceId: inst.instanceId,
          validTargetIds: new Set(la.validTargetIds),
          origin: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
        });
        setPointerPos({ x: e.clientX, y: e.clientY });
      }
      return;
    }

    setTargetingCard(null);
    dispatchWithSound(la.action);
  };

  // Click handler for any board card (Hero, Ally, Enemy, Location)
  const handleBoardCardClick = (inst: CardInstance) => {
    // 1. Manual attachment targeting arrow
    if (targetingCard) {
      if (targetingCard.validTargetIds.has(inst.instanceId)) {
        dispatchWithSound({
          type: 'PLAY_CARD',
          playerId: viewingPlayer.id,
          instanceId: targetingCard.instanceId,
          targetId: inst.instanceId,
        });
        setTargetingCard(null);
      } else {
        setTargetingCard(null);
      }
      return;
    }

    // 2. Active PendingChoice board target (only if this choice belongs to local player)
    if (state.pendingChoice && isMyPendingChoice) {
      const opt = state.pendingChoice.options.find(
        (o) => o.targetInstanceId === inst.instanceId && !o.disabled
      );
      if (opt) {
        onDispatch({
          type: 'RESOLVE_CHOICE',
          playerId: state.pendingChoice.playerId,
          selectedOptionIds: [opt.id],
        });
      }
      return;
    }

    // 3. Step-specific board interaction
    const matching = legalActions.find(
      (la) =>
        la.sourceInstanceId === inst.instanceId &&
        la.action.type !== 'ACTIVATE_ABILITY' &&
        la.action.type !== 'PLAY_CARD'
    );
    if (matching) {
      dispatchWithSound(matching.action);
    }
  };

  // Drag-and-drop play support
  const handleDropOnPlayZone = (e: React.DragEvent) => {
    e.preventDefault();
    if (!draggingCardId) return;
    const la = playableHandMap.get(draggingCardId);
    setDraggingCardId(null);
    if (la) {
      dispatchWithSound(la.action);
    }
  };

  const handleDropOnTargetCard = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (!draggingCardId) return;
    const la = playableHandMap.get(draggingCardId);
    setDraggingCardId(null);
    if (!la) return;
    if (la.requiresTarget && la.validTargetIds?.includes(targetId)) {
      dispatchWithSound({
        type: 'PLAY_CARD',
        playerId: viewingPlayer.id,
        instanceId: draggingCardId,
        targetId,
      });
    } else if (!la.requiresTarget) {
      dispatchWithSound(la.action);
    }
  };

  // Single MTG Arena contextual primary CTA button (Bottom-Right)
  const primaryCta = useMemo((): {
    label: string;
    tone: 'emerald' | 'amber' | 'red' | 'slate';
    action: GameAction;
  } | null => {
    if (state.gameOver || state.pendingChoice || state.revealedTopCardModal) return null;

    if (state.step === 'quest_commit' && state.activePlayerId === viewingPlayer.id) {
      return {
        label: `Commit to Quest (${questStatLabel}: ${totalQuestWP})`,
        tone: 'emerald',
        action: { type: 'CONFIRM_QUEST_COMMIT', playerId: viewingPlayer.id },
      };
    }

    if (state.step === 'combat_enemy_defend' && state.combat.currentDefendingPlayerId === viewingPlayer.id) {
      if (state.combat.currentDefenderIds.length > 0) {
        return {
          label: `Confirm Defenders (${state.combat.currentDefenderIds.length})`,
          tone: 'emerald',
          action: { type: 'CONFIRM_DEFENDERS', playerId: viewingPlayer.id },
        };
      }
      return {
        label: 'Take Undefended',
        tone: 'red',
        action: { type: 'DECLARE_UNDEFENDED', playerId: viewingPlayer.id },
      };
    }

    if (
      state.step === 'combat_player_attack_select_attackers' &&
      state.activePlayerId === viewingPlayer.id
    ) {
      if (state.combat.selectedAttackerIds.length > 0) {
        const atkTotal = state.combat.selectedAttackerIds.reduce(
          (s, id) =>
            s +
            getEffectiveStats(state, id, {
              attackingEnemyId: state.combat.selectedTargetEnemyId,
            }).attack,
          0
        );
        return {
          label: `Confirm Attack (ATK: ${atkTotal})`,
          tone: 'red',
          action: { type: 'CONFIRM_ATTACK', playerId: viewingPlayer.id },
        };
      }
      return {
        label: 'Cancel Target',
        tone: 'slate',
        action: { type: 'PASS_PLAYER_ATTACKS', playerId: viewingPlayer.id },
      };
    }

    if (
      state.step === 'combat_player_attack_select_enemy' &&
      state.activePlayerId === viewingPlayer.id
    ) {
      return {
        label: 'Done Attacking',
        tone: 'amber',
        action: { type: 'PASS_PLAYER_ATTACKS', playerId: viewingPlayer.id },
      };
    }

    if (state.step === 'encounter_optional' && state.activePlayerId === viewingPlayer.id) {
      return {
        label: 'Skip Optional Engagement',
        tone: 'amber',
        action: { type: 'PASS_OPTIONAL_ENGAGE', playerId: viewingPlayer.id },
      };
    }

    const passAction = legalActions.find((la) => la.action.type === 'PASS_ACTION_WINDOW');
    if (passAction) {
      return {
        label: state.step === 'planning_action' ? 'End Planning' : 'Pass Priority',
        tone: state.step === 'planning_action' ? 'emerald' : 'amber',
        action: passAction.action,
      };
    }

    return null;
  }, [state, viewingPlayer.id, totalQuestWP, legalActions]);

  const ctaColorClass: Record<string, string> = {
    emerald: 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-950/60',
    amber: 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-amber-950/60',
    red: 'bg-red-600 hover:bg-red-500 text-white shadow-red-950/60',
    slate: 'bg-slate-700 hover:bg-slate-600 text-slate-100',
  };

  const renderCardWithAttachments = (inst: CardInstance, isEnemy = false) => {
    const def = state.catalog[inst.cardCode];
    if (!def) return null;
    const stats = getEffectiveStats(state, inst.instanceId);
    const attachments = getAttachmentsOn(state, inst.instanceId);
    const isTarget = boardTargetIds.has(inst.instanceId);
    const isSelected =
      state.combat.currentEnemyId === inst.instanceId ||
      state.combat.selectedTargetEnemyId === inst.instanceId ||
      state.combat.selectedAttackerIds.includes(inst.instanceId) ||
      state.combat.currentDefenderIds.includes(inst.instanceId);
    const cardAbility = abilityByInstance.get(inst.instanceId);

    return (
      <div
        key={inst.instanceId}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => handleDropOnTargetCard(e, inst.instanceId)}
        className="flex flex-col items-center gap-1 shrink-0"
      >
        <div className="relative">
          <CardVisual
            def={def}
            instance={inst}
            stats={stats}
            scanMap={scanMap}
            allowRemoteImages={true}
            size="sm"
            targetable={isTarget}
            selected={isSelected}
            committed={inst.committedToQuest}
            onClick={() => handleBoardCardClick(inst)}
            onMouseEnter={() => onHoverCard(def, inst, stats)}
            onMouseLeave={() => onHoverCard(null)}
          />
        </div>

        {/* Guarded / Claimable status for Staging Objectives */}
        {def.type === 'Objective' && inst.zone === 'staging' && (
          <div
            className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${
              isObjectiveGuarded(state, inst.instanceId)
                ? 'bg-red-950/90 border-red-500/70 text-red-200'
                : 'bg-amber-950/90 border-amber-400/80 text-amber-200'
            }`}
          >
            {isObjectiveGuarded(state, inst.instanceId) ? 'Guarded' : 'Unguarded'}
          </div>
        )}

        {/* Direct Activated Ability Trigger */}
        {cardAbility && (
          <RuleTooltip
            title={`${def.baseName} · Ability`}
            badge="Action"
            content={cardAbility.description || def.text}
            footer={getCardFaq(def).ruling}
            placement="top"
          >
            <button
              onClick={() => dispatchWithSound(cardAbility.action)}
              className="max-w-[120px] truncate px-2 py-0.5 rounded bg-emerald-600/90 hover:bg-emerald-500 text-[10px] font-bold text-white flex items-center gap-1 shadow cursor-pointer"
            >
              <Zap className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">
                {cardAbility.label.split(':')[1]?.trim() || cardAbility.label}
              </span>
            </button>
          </RuleTooltip>
        )}

        {/* Stacked Attachments tucked cleanly below host */}
        {attachments.length > 0 && (
          <div className="w-[116px] space-y-0.5">
            {attachments.map((att) => {
              const attDef = state.catalog[att.cardCode];
              if (!attDef) return null;
              const attAbility = abilityByInstance.get(att.instanceId);
              const attTarget = boardTargetIds.has(att.instanceId);
              return (
                <div
                  key={att.instanceId}
                  onMouseEnter={() => onHoverCard(attDef, att)}
                  onMouseLeave={() => onHoverCard(null)}
                  onClick={() => handleBoardCardClick(att)}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium flex items-center justify-between gap-1 border ${
                    attTarget
                      ? 'bg-amber-950/90 border-amber-400 text-amber-200 cursor-pointer'
                      : att.conditionFromEncounter
                      ? 'bg-red-950/80 border-red-500/70 text-red-200'
                      : 'bg-[#171E2E] border-slate-700 text-slate-200'
                  } ${att.exhausted ? 'opacity-60' : ''}`}
                >
                  <span className="truncate">{attDef.baseName}</span>
                  {attAbility && (
                    <RuleTooltip
                      title={`${attDef.baseName} · Ability`}
                      badge="Attachment"
                      content={attAbility.description || attDef.text}
                      footer={getCardFaq(attDef).ruling}
                      placement="top"
                    >
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          dispatchWithSound(attAbility.action);
                        }}
                        className="shrink-0 px-1 py-0.2 rounded bg-emerald-600 hover:bg-emerald-500 text-[8.5px] font-bold text-white cursor-pointer"
                      >
                        Use
                      </button>
                    </RuleTooltip>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Shadow cards tucked cleanly below engaged enemy */}
        {isEnemy && inst.shadowCards.length > 0 && (
          <div className="w-[116px] space-y-0.5">
            {inst.shadowCards.map((sid, sIdx) => {
              const sc = state.cards[sid];
              if (!sc) return null;
              const scDef = state.catalog[sc.cardCode];
              return (
                <div
                  key={sid}
                  onMouseEnter={() => (!sc.faceDown && scDef ? onHoverCard(scDef, sc) : undefined)}
                  onMouseLeave={() => onHoverCard(null)}
                  className={`px-1.5 py-0.5 rounded text-[9px] font-semibold flex items-center gap-1 border ${
                    sc.faceDown
                      ? 'bg-amber-950/50 border-amber-700/60 text-amber-300'
                      : 'bg-red-950/85 border-red-500 text-red-200'
                  }`}
                >
                  <Flame className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">
                    {sc.faceDown ? `Shadow #${sIdx + 1}` : scDef?.baseName}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="h-full arena-bg flex flex-col overflow-hidden relative select-none"
      onMouseMove={(e) => {
        if (targetingCard) setPointerPos({ x: e.clientX, y: e.clientY });
      }}
      onClick={() => {
        if (targetingCard) setTargetingCard(null);
      }}
    >
      {/* 1. TOP HUD: 7-Phase Progress Bar + Live Quest Comparator */}
      <div className="shrink-0 px-4 py-2 bg-[#0A0D13]/95 border-b border-slate-800/90 flex items-center justify-between gap-4 flex-wrap">
        {/* Round & Phase Track */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <span className="text-xs font-mono-num font-bold text-amber-400 mr-1 shrink-0">
            R{state.round}
          </span>
          <div className="flex items-center gap-1">
            {PHASE_LIST.map((phase, idx) => {
              const active = state.phase === phase;
              const phaseRule = PHASE_RULES[phase as keyof typeof PHASE_RULES];
              return (
                <RuleTooltip
                  key={phase}
                  title={phaseRule ? `Phase ${phaseRule.number}: ${phaseRule.phase}` : phase}
                  badge="Turn Order"
                  content={phaseRule?.shortTooltip ?? ''}
                  footer={phaseRule?.keyRules[0]}
                >
                  <div
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors shrink-0 ${
                      active
                        ? 'bg-amber-500 text-slate-950 shadow'
                        : 'bg-slate-900/80 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {idx + 1}. {phase}
                  </div>
                </RuleTooltip>
              );
            })}
          </div>
        </div>

        {/* Active Step Label + Live WP vs Threat Comparator */}
        <div className="flex items-center gap-4 text-xs">
          <span className="text-slate-200 font-semibold hidden md:inline">
            {STEP_LABELS[state.step]}
          </span>
          <RuleTooltip
            title="Quest Resolution (WP vs Threat)"
            badge="Phase 3.5"
            content="If Committed Willpower > Staging Threat, place the difference as Progress on the Active Location first, with overflow going to the Quest Card."
            footer="If Threat > Willpower, every player raises their Threat dial by the difference. Active Location Threat is NOT counted."
          >
            <div className="flex items-center gap-2.5 font-mono-num px-2.5 py-1 rounded-lg bg-[#131823] border border-slate-700/80 cursor-help">
              <span
                className={`flex items-center gap-1 ${
                  phaseRules.questStatMode === 'attack'
                    ? 'text-red-300'
                    : phaseRules.questStatMode === 'defense'
                    ? 'text-amber-200'
                    : 'text-sky-300'
                }`}
              >
                {phaseRules.questStatMode === 'attack' ? (
                  <Swords className="w-3.5 h-3.5 text-red-400" />
                ) : phaseRules.questStatMode === 'defense' ? (
                  <Shield className="w-3.5 h-3.5 text-amber-300" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                )}
                {questStatLabel} {totalQuestWP}
              </span>
              <span className="text-slate-600">vs</span>
              <span className="text-amber-300 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                THR {totalStagingThreat}
              </span>
              <span
                className={`font-bold ${
                  totalQuestWP >= totalStagingThreat ? 'text-emerald-400' : 'text-red-400'
                }`}
              >
                ({totalQuestWP >= totalStagingThreat ? '+' : ''}
                {totalQuestWP - totalStagingThreat})
              </span>
            </div>
          </RuleTooltip>
        </div>
      </div>

      {/* 2. UPPER ZONE: Quest, Active Location, Staging Area, Encounter Piles */}
      <div className="shrink-0 px-4 py-2.5 bg-[#0E121B]/80 border-b border-slate-800/80 flex items-start gap-4 overflow-x-auto thin-scroll">
        {/* Quest Card & Progress */}
        <div className="shrink-0 flex flex-col items-center gap-1">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-amber-400">
            Stage {currentQuestDef?.stageLetter ?? '1B'} · Quest
          </div>
          {currentQuestDef && (
            <div
              onMouseEnter={() => onHoverCard(currentQuestDef)}
              onMouseLeave={() => onHoverCard(null)}
              className="relative overflow-hidden w-[170px] h-[120px] rounded-lg bg-gradient-to-br from-amber-950/75 via-[#171512] to-[#0D0E12] border border-amber-500/70 p-2.5 flex flex-col justify-between shadow-lg"
            >
              {currentQuestDef.imageUrl && (
                <>
                  <img
                    src={currentQuestDef.imageUrl}
                    alt={currentQuestDef.name}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                    className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/60 to-black/55 pointer-events-none" />
                </>
              )}
              <div className="relative z-10">
                <div className="font-display text-xs font-bold text-amber-200 leading-tight line-clamp-2 drop-shadow">
                  {currentQuestDef.name}
                </div>
                <p className="text-[9px] text-slate-200/95 mt-1 line-clamp-3 leading-snug">
                  {currentQuestDef.text}
                </p>
              </div>
              <div className="relative z-10">
                <div className="flex items-center justify-between text-[10px] font-mono-num text-emerald-300 mb-0.5">
                  <span>Progress</span>
                  <div className="flex items-center gap-1.5">
                    {questTimeTokens !== null && (
                      <span className="px-1 rounded bg-violet-950/90 border border-violet-400/70 text-violet-200 text-[9px]">
                        T:{questTimeTokens}
                      </span>
                    )}
                    <span>
                      {state.questProgress} / {currentQuestDef.questPoints || 'Boss'}
                    </span>
                  </div>
                </div>
                {currentQuestDef.questPoints ? (
                  <div className="h-1.5 w-full rounded-full bg-slate-900/90 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((state.questProgress / currentQuestDef.questPoints) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* Active Location Slot */}
        <div className="shrink-0 flex flex-col items-center gap-1">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-sky-400">
            Active Location
          </div>
          {activeLocation ? (
            renderCardWithAttachments(activeLocation)
          ) : (
            <div className="w-[116px] h-[162px] rounded-lg border border-dashed border-slate-700/80 bg-[#0B0E14]/50 flex flex-col items-center justify-center text-center p-2 text-[10px] text-slate-500">
              <Compass className="w-5 h-5 mb-1 opacity-40" />
              No Active Location
            </div>
          )}
        </div>

        {/* Staging Area */}
        <div className="flex-1 min-w-[260px] flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
              Staging Area ({stagingCards.length}) · Threat {totalStagingThreat}
            </span>
          </div>
          <div className="min-h-[164px] rounded-lg bg-[#0B0F17]/75 border border-slate-800/80 p-2 flex items-start gap-2.5 overflow-x-auto thin-scroll">
            {stagingCards.length === 0 ? (
              <div className="m-auto text-xs text-slate-500 italic">Staging Area Clear</div>
            ) : (
              stagingCards.map((sc) => renderCardWithAttachments(sc))
            )}
          </div>
        </div>

        {/* Encounter Deck & Discard Counters */}
        <div className="shrink-0 flex flex-col gap-2 pt-4">
          <div className="w-[88px] px-2.5 py-2 rounded-lg bg-[#141720] border border-amber-800/50 text-center">
            <div className="text-[9px] uppercase tracking-wider text-amber-400">Encounter</div>
            <div className="text-lg font-mono-num font-bold text-slate-100">
              {state.encounterDeckIds.length}
            </div>
          </div>
          <button
            onClick={() => setDiscardViewer('encounter')}
            className="w-[88px] px-2.5 py-2 rounded-lg bg-[#141720] hover:bg-slate-800 border border-slate-700 text-center cursor-pointer transition-colors"
          >
            <div className="text-[9px] uppercase tracking-wider text-slate-400">Enc. Discard</div>
            <div className="text-base font-mono-num font-bold text-slate-300">
              {state.encounterDiscardIds.length}
            </div>
          </button>
          {state.victoryDisplayIds.length > 0 && (
            <div className="w-[88px] px-2 py-1 rounded bg-emerald-950/60 border border-emerald-700/60 text-center text-[10px] font-mono-num text-emerald-300">
              VP:{' '}
              {state.victoryDisplayIds.reduce(
                (s, id) => s + (state.catalog[state.cards[id]?.cardCode]?.victoryPoints ?? 0),
                0
              )}
            </div>
          )}
          {state.setAsideIds.length > 0 && (
            <div className="w-[88px] px-2 py-1 rounded bg-violet-950/60 border border-violet-700/60 text-center text-[10px] font-mono-num text-violet-300">
              Aside: {state.setAsideIds.length}
            </div>
          )}
        </div>
      </div>

      {/* 3. MIDDLE ZONE: Left 1P/2P Switcher + Center Player Board + Right Engaged Enemies */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDropOnPlayZone}
        className="flex-1 min-h-0 flex overflow-hidden"
      >
        {/* Left: Compact Player Switcher & Threat Dial */}
        <div className="w-[152px] shrink-0 p-3 bg-[#0C1018]/90 border-r border-slate-800/80 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            {state.playerOrder.map((pid) => {
              const p = state.players[pid];
              const isViewing = viewingPlayer.id === pid;
              const isPriority = priorityPlayerId === pid;
              const isFirst = state.firstPlayerId === pid;
              return (
                <button
                  key={pid}
                  onClick={() => setViewingPlayerId(pid)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                    isViewing
                      ? 'bg-[#171F2E] border-amber-400/90'
                      : 'bg-[#10151F] border-slate-800 hover:border-slate-600'
                  } ${p.eliminated ? 'opacity-45' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-100 truncate">{p.name}</span>
                    {isFirst && (
                      <span title="First Player Token">
                        <Crown className="w-3.5 h-3.5 text-amber-400" />
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between">
                    <span className="text-[10px] uppercase tracking-wider text-slate-400">
                      Threat
                    </span>
                    <span
                      className={`text-lg font-mono-num font-bold ${
                        p.threat >= 42
                          ? 'text-red-400'
                          : p.threat >= 34
                          ? 'text-amber-300'
                          : 'text-slate-100'
                      }`}
                    >
                      {p.threat}
                      <span className="text-[10px] text-slate-500">/50</span>
                    </span>
                  </div>
                  {isPriority && !state.gameOver && (
                    <div className="mt-1 text-[10px] font-semibold text-emerald-400">
                      Active Priority
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Deck & Discard Counters */}
          <div className="space-y-1.5 text-xs">
            <div className="px-2.5 py-1.5 rounded bg-[#131823] border border-slate-800 flex items-center justify-between">
              <span className="text-slate-400 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" /> Deck
              </span>
              <span className="font-mono-num font-bold text-slate-200">{playerDeckCount}</span>
            </div>
            <button
              onClick={() => setDiscardViewer('player')}
              className="w-full px-2.5 py-1.5 rounded bg-[#131823] hover:bg-slate-800 border border-slate-800 flex items-center justify-between cursor-pointer transition-colors"
            >
              <span className="text-slate-400">Discard</span>
              <span className="font-mono-num font-bold text-slate-200">
                {playerDiscardCards.length}
              </span>
            </button>
          </div>
        </div>

        {/* Center: Heroes & Allies Play Area */}
        <div className="flex-1 min-w-0 p-3.5 overflow-auto thin-scroll flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
              {viewingPlayer.name}&apos;s Fellowship — Heroes ({playerHeroes.length}) & Allies (
              {playerAllies.length})
            </span>
            {state.combat.currentEnemyId && state.step === 'combat_enemy_defend' && (
              <span className="text-xs font-semibold text-red-300 flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5" />
                Click a glowing ready character to defend against{' '}
                {state.catalog[state.cards[state.combat.currentEnemyId]?.cardCode]?.name}!
              </span>
            )}
            {state.step === 'combat_player_attack_select_attackers' && (
              <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                <Swords className="w-3.5 h-3.5" />
                Select attackers for{' '}
                {state.catalog[state.cards[state.combat.selectedTargetEnemyId!]?.cardCode]?.name},
                then click Confirm Attack!
              </span>
            )}
          </div>

          <div className="flex items-start gap-3 flex-wrap">
            {playerHeroes.map((h) => renderCardWithAttachments(h))}
            {playerAllies.length > 0 && (
              <div className="w-px self-stretch bg-slate-800 mx-1 hidden sm:block" />
            )}
            {playerAllies.map((a) => renderCardWithAttachments(a))}
          </div>
        </div>

        {/* Right: Engaged Enemies Zone */}
        <div className="w-[270px] xl:w-[320px] shrink-0 p-3 bg-[#120D10]/70 border-l border-red-950/60 overflow-y-auto thin-scroll flex flex-col gap-2.5">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-red-400 flex items-center justify-between">
            <span>Engaged with {viewingPlayer.name} ({engagedEnemies.length})</span>
          </div>

          {engagedEnemies.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-500 italic text-center px-4">
              No enemies engaged
            </div>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              {engagedEnemies.map((e) => renderCardWithAttachments(e, true))}
            </div>
          )}

          {otherEngagedEnemies.length > 0 && (
            <div className="pt-2 mt-2 border-t border-slate-800/80 space-y-2">
              <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
                Other Player&apos;s Engaged ({otherEngagedEnemies.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {otherEngagedEnemies.map((e) => renderCardWithAttachments(e, true))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Online Teammate Waiting Banner (non-blocking) */}
      {isOnline && state.pendingChoice && !isMyPendingChoice && (
        <div className="mx-4 mb-1 px-3.5 py-1.5 rounded-lg bg-sky-950/85 border border-sky-500/40 text-xs text-sky-200 flex items-center justify-between gap-2">
          <span>
            Waiting for{' '}
            <strong>{state.players[state.pendingChoice.playerId]?.name ?? 'Teammate'}</strong> to
            resolve: {state.pendingChoice.title}
          </span>
          <span className="font-mono-num text-[10px] uppercase text-sky-400">Co-Op Sync</span>
        </div>
      )}

      {/* 4. BOTTOM ZONE: Fanned Hand + MTG Arena Primary CTA & Controls */}
      <div className="shrink-0 bg-gradient-to-t from-[#080A0F] via-[#0B0F17]/95 to-transparent border-t border-slate-800/80 flex items-end justify-between px-4 pb-2 relative">
        {/* Centered HandFan (masked when spectating another online player's board) */}
        <div className="flex-1 min-w-0">
          {isOnline && viewingPlayer.id !== localPlayerId ? (
            <div className="h-[118px] flex items-center justify-center gap-3 text-xs text-slate-400">
              <span>
                Spectating <strong className="text-slate-200">{viewingPlayer.name}</strong> ·{' '}
                {viewingHand.length} cards in hand
              </span>
              {localPlayerId && (
                <button
                  onClick={() => setViewingPlayerId(localPlayerId)}
                  className="px-3 py-1 rounded-md bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 font-semibold cursor-pointer"
                >
                  Back to My Seat
                </button>
              )}
            </div>
          ) : (
            <HandFan
              cards={viewingHand}
              catalog={state.catalog}
              scanMap={scanMap}
              allowRemoteImages={true}
              playableIds={new Set(playableHandMap.keys())}
              selectedId={targetingCard?.instanceId ?? null}
              onCardClick={handleHandCardClick}
              onCardDragStart={(inst) => setDraggingCardId(inst.instanceId)}
              onCardDragEnd={() => setDraggingCardId(null)}
              onHoverCard={(def, inst) =>
                onHoverCard(def, inst, inst ? getEffectiveStats(state, inst.instanceId) : undefined)
              }
            />
          )}
        </div>

        {/* Bottom-Right Competitive Action Cluster */}
        <div className="shrink-0 flex flex-col items-end gap-2 pb-2 pl-3 z-20">
          {/* Utility Controls Row */}
          <div className="flex items-center gap-1.5 flex-wrap justify-end">
            <button
              onClick={toggleTooltips}
              title="Toggle contextual Official FAQ & Keyword tooltips on cards, abilities, and phases."
              className={`px-2 py-1 rounded text-[11px] font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                tooltipsEnabled
                  ? 'bg-amber-500/20 border-amber-400/80 text-amber-200'
                  : 'bg-[#131823] border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              FAQ: {tooltipsEnabled ? 'ON' : 'OFF'}
            </button>

            <button
              onClick={onOpenRules}
              title="Open the Rules Reference & Official FAQ compendium without losing your match."
              className="px-2 py-1 rounded text-[11px] font-semibold border bg-[#131823] hover:bg-slate-800 border-slate-700 text-slate-200 flex items-center gap-1 transition-colors cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-amber-400" />
              Rules
            </button>

            <button
              onClick={() => onDispatch({ type: 'TOGGLE_FULL_CONTROL' })}
              title="When OFF, empty action windows auto-pass automatically. Turn ON to hold priority at every step."
              className={`px-2.5 py-1 rounded text-[11px] font-semibold border transition-colors cursor-pointer ${
                state.fullControl
                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                  : 'bg-[#131823] border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              Full Control: {state.fullControl ? 'ON' : 'OFF'}
            </button>

            <button
              onClick={() => {
                soundFx.muted = !muted;
                setMuted(!muted);
              }}
              title={muted ? 'Unmute Sound FX' : 'Mute Sound FX'}
              className="p-1.5 rounded bg-[#131823] hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            {onlineRoom && (
              <>
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(onlineRoom.code);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 1600);
                    } catch {
                      // Ignore clipboard restrictions
                    }
                  }}
                  title="Copy room join code"
                  className="px-2 py-1 rounded text-[11px] font-mono-num font-bold border bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/45 text-amber-200 flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {copiedCode ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {onlineRoom.code}
                </button>
                <button
                  onClick={() => {
                    setChatOpen((o) => !o);
                    setLogOpen(false);
                  }}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                    chatOpen
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-[#131823] border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Chat ({onlineRoom.chat.length})
                </button>
              </>
            )}

            <button
              onClick={() => {
                setLogOpen((o) => !o);
                setChatOpen(false);
              }}
              className={`px-2.5 py-1 rounded text-[11px] font-semibold border flex items-center gap-1 transition-colors cursor-pointer ${
                logOpen
                  ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                  : 'bg-[#131823] border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <ScrollText className="w-3.5 h-3.5" />
              Log ({state.log.length})
            </button>
          </div>

          {/* Primary MTG Arena CTA */}
          {primaryCta ? (
            <button
              onClick={() => dispatchWithSound(primaryCta.action)}
              className={`min-w-[210px] px-5 py-3 rounded-xl text-sm font-bold shadow-xl transition-all cursor-pointer ${ctaColorClass[primaryCta.tone]}`}
            >
              {primaryCta.label}
            </button>
          ) : (
            <div className="min-w-[210px] px-5 py-3 rounded-xl bg-slate-900/90 border border-slate-700 text-xs font-semibold text-slate-400 text-center">
              {state.pendingChoice
                ? isMyPendingChoice
                  ? 'Resolve Prompt Above'
                  : `Waiting on ${state.players[state.pendingChoice.playerId]?.name}`
                : isOnline && viewingPlayer.id !== localPlayerId
                ? 'Spectating Teammate'
                : viewingPlayer.id !== priorityPlayerId
                ? `Waiting on ${state.players[priorityPlayerId]?.name}`
                : 'Select Board Target'}
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Co-Op Table Chat Drawer */}
      {chatOpen && onlineRoom && onSendChat && (
        <div className="fixed right-4 bottom-28 z-40 w-[330px] max-h-[50vh] rounded-xl bg-[#0F141E]/95 border border-slate-700 shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
          <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
              Room {onlineRoom.code} Chat
            </span>
            <button
              onClick={() => setChatOpen(false)}
              className="text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-1.5 text-xs min-h-[140px]">
            {onlineRoom.chat.length === 0 ? (
              <div className="text-[11px] text-slate-500 italic">No messages yet.</div>
            ) : (
              onlineRoom.chat.map((m) => (
                <div key={m.id} className="leading-snug">
                  <span className="font-bold text-amber-300 mr-1.5">{m.senderName}:</span>
                  <span className="text-slate-200">{m.text}</span>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatDraft.trim()) return;
              onSendChat(chatDraft);
              setChatDraft('');
            }}
            className="flex border-t border-slate-800"
          >
            <input
              type="text"
              maxLength={300}
              value={chatDraft}
              onChange={(e) => setChatDraft(e.target.value)}
              placeholder="Send message..."
              className="flex-1 px-3 py-2 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!chatDraft.trim()}
              className="px-3 py-2 text-emerald-400 hover:text-emerald-300 disabled:text-slate-600 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Collapsible Chronological Game Log Drawer */}
      {logOpen && (
        <div className="fixed right-4 bottom-28 z-40 w-[340px] max-h-[52vh] rounded-xl bg-[#0F141E]/95 border border-slate-700 shadow-2xl flex flex-col overflow-hidden backdrop-blur-md">
          <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Chronological Game Log
            </span>
            <button
              onClick={() => setLogOpen(false)}
              className="text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto thin-scroll p-3 space-y-1.5 text-[11px]">
            {state.log.map((entry) => {
              const toneClass =
                entry.tone === 'warning'
                  ? 'text-red-300'
                  : entry.tone === 'combat'
                  ? 'text-orange-200'
                  : entry.tone === 'quest'
                  ? 'text-sky-300'
                  : entry.tone === 'shadow'
                  ? 'text-amber-300'
                  : entry.tone === 'victory'
                  ? 'text-emerald-300 font-semibold'
                  : entry.tone === 'action'
                  ? 'text-purple-200'
                  : 'text-slate-300';
              return (
                <div key={entry.id} className="leading-snug">
                  <span className="font-mono-num text-[10px] text-slate-500 mr-1.5">
                    [R{entry.round}·{entry.phase.slice(0, 3)}]
                  </span>
                  <span className={toneClass}>{entry.message}</span>
                </div>
              );
            })}
            <div ref={logEndRef} />
          </div>
        </div>
      )}

      {/* Discard Pile Viewer Modal */}
      {discardViewer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[75vh] rounded-xl bg-[#131823] border border-slate-700 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-100">
                {discardViewer === 'player'
                  ? `${viewingPlayer.name}'s Discard Pile (${playerDiscardCards.length})`
                  : `Encounter Discard Pile (${state.encounterDiscardIds.length})`}
              </h3>
              <button
                onClick={() => setDiscardViewer(null)}
                className="text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto thin-scroll p-4 flex flex-wrap gap-3">
              {(discardViewer === 'player'
                ? playerDiscardCards
                : state.encounterDiscardIds
                    .map((id) => state.cards[id])
                    .filter((c): c is CardInstance => Boolean(c))
              ).map((c) => {
                const def = state.catalog[c.cardCode];
                if (!def) return null;
                return (
                  <CardVisual
                    key={c.instanceId}
                    def={def}
                    scanMap={scanMap}
                    allowRemoteImages={true}
                    size="sm"
                    onMouseEnter={() => onHoverCard(def)}
                    onMouseLeave={() => onHoverCard(null)}
                  />
                );
              })}
              {(discardViewer === 'player'
                ? playerDiscardCards.length
                : state.encounterDiscardIds.length) === 0 && (
                <div className="text-xs text-slate-400 italic">Discard pile is empty.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Animated SVG Targeting Arrow */}
      <TargetingArrow from={targetingCard?.origin ?? null} to={pointerPos} />

      {/* Guided Pending Choice & Scry Modals (only shown for local player's prompts in Online Co-Op) */}
      <PendingChoiceOverlay
        state={isMyTopCardModal ? state : { ...state, revealedTopCardModal: null }}
        choice={isMyPendingChoice ? state.pendingChoice : null}
        scanMap={scanMap}
        allowRemoteImages={true}
        onResolveChoice={(selectedOptionIds, cancelled) => {
          if (!state.pendingChoice || !isMyPendingChoice) return;
          onDispatch({
            type: 'RESOLVE_CHOICE',
            playerId: state.pendingChoice.playerId,
            selectedOptionIds,
            cancelled,
          });
        }}
        onResolveTopCardModal={(moveToBottom) => {
          if (!isMyTopCardModal) return;
          onDispatch({ type: 'RESOLVE_TOP_CARD_MODAL', moveToBottom });
        }}
      />

      {/* Victory / Defeat Official Score Modal */}
      {state.gameOver && (
        <VictoryModal
          result={state.gameOver}
          onPlayAgain={onPlayAgain}
          onReturnLobby={onReturnLobby}
        />
      )}
    </div>
  );
};
