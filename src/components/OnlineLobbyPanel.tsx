import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  MessageSquare,
  Play,
  PlusCircle,
  Send,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import type { CardDefinition, DeckDefinition } from '../engine/types';
import { validateDeck } from '../engine/deckValidator';
import { groupDecksByBlock } from '../engine/starterDecks';
import type { MultiplayerRoomHook } from '../hooks/useMultiplayerRoom';
import type { ScenarioDifficultyMode } from '../shared/multiplayerTypes';
import { CardVisual } from './CardVisual';

interface OnlineLobbyPanelProps {
  mp: MultiplayerRoomHook;
  catalog: Record<string, CardDefinition>;
  decks: DeckDefinition[];
  selectedDeckId: string;
  onSelectDeck: (id: string) => void;
  scanMap: Record<string, string>;
  selectedScenarioSlug: string;
  selectedScenarioTitle: string;
  scenarioMode: ScenarioDifficultyMode;
  onResumeOnlineMatch: () => void;
}

export const OnlineLobbyPanel: React.FC<OnlineLobbyPanelProps> = ({
  mp,
  catalog,
  decks,
  selectedDeckId,
  onSelectDeck,
  scanMap,
  selectedScenarioSlug,
  selectedScenarioTitle,
  scenarioMode,
  onResumeOnlineMatch,
}) => {
  const [playerName, setPlayerName] = useState<string>('Ranger');
  const [maxPlayers, setMaxPlayers] = useState<number>(2);
  const [joinCodeInput, setJoinCodeInput] = useState<string>(() => mp.inviteCodeFromUrl ?? '');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [chatInput, setChatInput] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);

  const groupedDecks = useMemo(() => groupDecksByBlock(decks), [decks]);
  const selectedDeck = decks.find((d) => d.id === selectedDeckId) ?? decks[0];
  const deckValidation = selectedDeck ? validateDeck(selectedDeck, catalog) : null;

  const { room, localPlayerId } = mp;
  const localSeat = room?.seats.find((s) => s.playerId === localPlayerId) ?? null;
  const isHost = Boolean(localSeat?.isHost);

  // Sync host's scenario selection to the room whenever host picks a different scenario/mode
  useEffect(() => {
    if (!room || !isHost || room.status !== 'lobby') return;
    if (
      room.scenarioSlug !== selectedScenarioSlug ||
      room.scenarioMode !== scenarioMode
    ) {
      void mp.updateRoom({
        scenarioSlug: selectedScenarioSlug,
        scenarioTitle: selectedScenarioTitle,
        scenarioMode,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedScenarioSlug, selectedScenarioTitle, scenarioMode, isHost, room?.code, room?.status]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [room?.chat.length]);

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedType('code');
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // Clipboard blocked in restricted frame
    }
  };

  const handleCopyInviteLink = async () => {
    if (!room) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('room', room.code);
      await navigator.clipboard.writeText(url.toString());
      setCopiedType('link');
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // Clipboard blocked in restricted frame
    }
  };

  const handleDeckChangeInRoom = (newDeckId: string) => {
    onSelectDeck(newDeckId);
    if (!room || room.status !== 'lobby') return;
    const nextDeck = decks.find((d) => d.id === newDeckId);
    if (nextDeck) {
      void mp.updateRoom({ deck: nextDeck }, catalog);
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    mp.sendChat(chatInput);
    setChatInput('');
  };

  // ============================================================
  // VIEW A: CREATE OR JOIN A ROOM
  // ============================================================
  if (!room) {
    return (
      <div className="space-y-4">
        {mp.error && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/40 px-3.5 py-2.5 text-xs text-red-300 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              {mp.error}
            </span>
            <button
              onClick={mp.clearError}
              className="text-[11px] underline text-red-200 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Display Name & Deck Picker */}
        <div className="rounded-lg bg-[#0D111A] border border-slate-800 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Your Player Name
              </label>
              <input
                type="text"
                maxLength={28}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="e.g. Aragorn"
                className="w-full px-3 py-1.5 rounded-lg bg-[#151C2A] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                Your Fellowship Deck
              </label>
              <select
                value={selectedDeck?.id ?? ''}
                onChange={(e) => onSelectDeck(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[#151C2A] border border-slate-700 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
              >
                {groupedDecks.map((group) => (
                  <optgroup key={group.block} label={group.block}>
                    {group.decks.map((d) => {
                      const count = Object.values(d.cardCounts).reduce((a, b) => a + b, 0);
                      return (
                        <option key={d.id} value={d.id}>
                          {d.name} ({count} cards)
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>

          {selectedDeck && deckValidation && (
            <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
              <div className="flex items-center gap-2">
                {selectedDeck.heroCodes.map((code) => {
                  const def = catalog[code];
                  if (!def) return null;
                  return <CardVisual key={code} def={def} scanMap={scanMap} size="xs" />;
                })}
              </div>
              <div className="text-xs text-slate-300 space-y-0.5">
                <div>
                  Starting Threat:{' '}
                  <span className="font-mono-num font-bold text-amber-300">
                    {deckValidation.startingThreat}
                  </span>
                </div>
                <div className="text-slate-400">
                  {deckValidation.cardCount}/{deckValidation.minCards} cards ·{' '}
                  {deckValidation.heroSpheres.join(', ')}
                </div>
                {!deckValidation.valid && (
                  <div className="text-[11px] text-red-400">{deckValidation.errors[0]}</div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Two Side-by-Side Paths: Create Room vs Join with Code */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Host / Create Room */}
          <div className="rounded-xl bg-[#0D111A] border border-amber-500/35 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-amber-300 font-display font-bold text-sm">
                <PlusCircle className="w-4 h-4" />
                Host a Co-Op Room
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Create a private lobby for{' '}
                <strong className="text-slate-200">{selectedScenarioTitle}</strong> and get a
                6-character join code to share with your friends.
              </p>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Max Players
                </span>
                <div className="inline-flex rounded-md bg-[#151C2A] p-0.5 border border-slate-700">
                  {[2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMaxPlayers(n)}
                      className={`px-2.5 py-0.5 rounded text-xs font-mono-num font-bold cursor-pointer ${
                        maxPlayers === n
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-400 hover:text-slate-100'
                      }`}
                    >
                      {n}P
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={mp.busy || !selectedDeck || !deckValidation?.valid}
              onClick={() => {
                if (!selectedDeck) return;
                void mp.createRoom({
                  playerName: playerName.trim() || 'Player 1',
                  maxPlayers,
                  scenarioSlug: selectedScenarioSlug,
                  scenarioTitle: selectedScenarioTitle,
                  scenarioMode,
                  deck: selectedDeck,
                  catalog,
                });
              }}
              className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {mp.busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Crown className="w-4 h-4" />
              )}
              Create Room & Get Code
            </button>
          </div>

          {/* Guest / Join by Code */}
          <div className="rounded-xl bg-[#0D111A] border border-sky-500/35 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sky-300 font-display font-bold text-sm">
                <LogIn className="w-4 h-4" />
                Join with Room Code
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Enter the 6-character code shared by the host to join their fellowship lobby and
                play together in real time.
              </p>
              <div className="pt-1">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCodeInput}
                  onChange={(e) =>
                    setJoinCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                  }
                  placeholder="ENTER CODE (E.G. K7M4XP)"
                  className="w-full px-3 py-2 rounded-lg bg-[#151C2A] border border-slate-700 text-center font-mono-num text-base font-bold tracking-[0.28em] text-sky-200 placeholder:text-[11px] placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={
                mp.busy ||
                joinCodeInput.trim().length !== 6 ||
                !selectedDeck ||
                !deckValidation?.valid
              }
              onClick={() => {
                if (!selectedDeck) return;
                void mp.joinRoom({
                  code: joinCodeInput,
                  playerName: playerName.trim() || 'Player 2',
                  deck: selectedDeck,
                  catalog,
                });
              }}
              className="w-full py-2.5 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-slate-700 disabled:text-slate-400 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {mp.busy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              Join Fellowship Room
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================
  // VIEW B: ACTIVE CO-OP WAITING ROOM
  // ============================================================
  const allGuestsReady = room.seats.filter((s) => !s.isHost).every((s) => s.ready);
  const canHostLaunch =
    isHost && !mp.busy && room.seats.length >= 2 && allGuestsReady && room.status === 'lobby';
  const emptySeatCount = Math.max(0, room.maxPlayers - room.seats.length);

  return (
    <div className="space-y-4">
      {mp.error && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/40 px-3.5 py-2 text-xs text-red-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            {mp.error}
          </span>
          <button
            onClick={mp.clearError}
            className="text-[11px] underline text-red-200 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Room Code Share Banner */}
      <div className="rounded-xl bg-gradient-to-r from-[#131B2C] via-[#152035] to-[#131B2C] border border-amber-500/40 p-4 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-amber-400 flex items-center gap-2">
            <span>Co-Op Room Code</span>
            <span className="text-slate-500">•</span>
            <span className="text-slate-300">
              {room.seats.length}/{room.maxPlayers} Players
            </span>
          </div>
          <div className="font-mono-num text-3xl font-black tracking-[0.28em] text-amber-200 mt-0.5 select-all">
            {room.code}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Quest: <strong className="text-slate-100">{room.scenarioTitle}</strong>{' '}
            <span className="capitalize text-slate-400">({room.scenarioMode})</span>
            {isHost && (
              <span className="text-amber-300/80 ml-1.5">
                · Change scenario on the left panel
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-xs font-bold text-amber-200 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {copiedType === 'code' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                Code Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy Code
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyInviteLink()}
            className="px-3 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-xs font-bold text-sky-200 flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {copiedType === 'link' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                Link Copied
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5" />
                Copy Invite Link
              </>
            )}
          </button>
        </div>
      </div>

      {/* Fellowship Seats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {room.seats.map((seat) => {
          const isMe = seat.playerId === localPlayerId;
          return (
            <div
              key={seat.playerId}
              className={`rounded-lg p-3.5 border space-y-2.5 ${
                isMe
                  ? 'bg-[#121A2B] border-amber-500/45'
                  : 'bg-[#0D111A] border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      seat.connected ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                    title={seat.connected ? 'Online' : 'Reconnecting'}
                  />
                  <span className="text-xs font-bold text-slate-100 truncate">
                    {seat.name}
                    {isMe && <span className="text-amber-300 font-normal ml-1">(You)</span>}
                  </span>
                  {seat.isHost && (
                    <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                </div>

                {seat.ready ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-bold uppercase text-emerald-300 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    {seat.isHost ? 'Host' : 'Ready'}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-semibold uppercase text-slate-400">
                    Choosing
                  </span>
                )}
              </div>

              {seat.deckSummary && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span className="truncate font-medium">{seat.deckSummary.name}</span>
                    <span className="font-mono-num text-amber-300 shrink-0 ml-2">
                      Threat {seat.deckSummary.startingThreat}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {seat.deckSummary.heroCodes.map((hCode) => {
                      const def = catalog[hCode];
                      if (!def) {
                        return (
                          <span
                            key={hCode}
                            className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300"
                          >
                            {hCode}
                          </span>
                        );
                      }
                      return <CardVisual key={hCode} def={def} scanMap={scanMap} size="xs" />;
                    })}
                  </div>
                </div>
              )}

              {isMe && room.status === 'lobby' && (
                <div className="pt-1">
                  <select
                    value={selectedDeck?.id ?? ''}
                    onChange={(e) => handleDeckChangeInRoom(e.target.value)}
                    aria-label="Change your deck"
                    className="w-full px-2.5 py-1 rounded bg-[#0B0E14] border border-slate-700 text-[11px] text-slate-200 focus:outline-none focus:border-amber-500"
                  >
                    {groupedDecks.map((group) => (
                      <optgroup key={group.block} label={group.block}>
                        {group.decks.map((d) => (
                          <option key={d.id} value={d.id}>
                            Deck: {d.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              )}
            </div>
          );
        })}

        {/* Open Seat Placeholders */}
        {Array.from({ length: emptySeatCount }).map((_, idx) => (
          <div
            key={`open-${idx}`}
            className="rounded-lg p-4 border border-dashed border-slate-700/80 bg-[#0B0E14]/60 flex flex-col items-center justify-center text-center gap-1.5 min-h-[118px]"
          >
            <Users className="w-5 h-5 text-slate-500" />
            <div className="text-xs font-semibold text-slate-300">Waiting for Player...</div>
            <div className="text-[11px] text-slate-500">
              Share code <strong className="font-mono-num text-amber-300">{room.code}</strong> to join
            </div>
          </div>
        ))}
      </div>

      {/* Room Chat */}
      <div className="rounded-lg bg-[#0B0E14] border border-slate-800 flex flex-col overflow-hidden">
        <div className="px-3 py-1.5 border-b border-slate-800 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
          <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
          Fellowship Lobby Chat
        </div>
        <div className="h-24 overflow-y-auto thin-scroll px-3 py-2 space-y-1 text-xs">
          {room.chat.length === 0 ? (
            <div className="text-[11px] text-slate-500 italic">
              Coordinate your heroes and spheres with your teammates here.
            </div>
          ) : (
            room.chat.map((m) => (
              <div key={m.id} className="leading-snug">
                <span className="font-bold text-amber-300 mr-1.5">{m.senderName}:</span>
                <span className="text-slate-200">{m.text}</span>
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>
        <form onSubmit={handleSendChat} className="flex border-t border-slate-800">
          <input
            type="text"
            maxLength={300}
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder="Message your fellowship..."
            className="flex-1 px-3 py-1.5 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!chatInput.trim()}
            className="px-3 py-1.5 text-sky-400 hover:text-sky-300 disabled:text-slate-600 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
        <button
          type="button"
          onClick={() => void mp.leaveRoom()}
          className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-300 flex items-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          Leave Room
        </button>

        <div className="flex items-center gap-2.5 flex-wrap">
          {room.status === 'playing' && mp.onlineGameState && (
            <button
              type="button"
              onClick={onResumeOnlineMatch}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Return to Active Co-Op Table
            </button>
          )}

          {room.status === 'lobby' && !isHost && localSeat && (
            <button
              type="button"
              onClick={() => void mp.updateRoom({ ready: !localSeat.ready })}
              className={`px-5 py-2.5 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer ${
                localSeat.ready
                  ? 'bg-emerald-600/20 border border-emerald-400 text-emerald-200 hover:bg-emerald-600/30'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              {localSeat.ready ? 'Ready! (Click to Cancel)' : 'I Am Ready'}
            </button>
          )}

          {room.status === 'lobby' && isHost && (
            <button
              type="button"
              disabled={!canHostLaunch}
              onClick={() => void mp.startMatch()}
              className="px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
            >
              {mp.busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Starting Co-Op Quest...
                </>
              ) : room.seats.length < 2 ? (
                <>Waiting for 2nd Player...</>
              ) : !allGuestsReady ? (
                <>Waiting for Players to Ready...</>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  Begin Co-Op Quest ({room.seats.length}P)
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
