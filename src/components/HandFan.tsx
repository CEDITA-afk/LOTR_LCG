import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { CardDefinition, CardInstance } from '../engine/types';
import { CardVisual } from './CardVisual';

interface HandFanProps {
  cards: CardInstance[];
  catalog: Record<string, CardDefinition>;
  scanMap: Record<string, string>;
  allowRemoteImages?: boolean;
  playableIds: Set<string>;
  selectedId: string | null;
  onCardClick: (inst: CardInstance, e: React.MouseEvent) => void;
  onCardDragStart: (inst: CardInstance, e: React.DragEvent) => void;
  onCardDragEnd: () => void;
  onHoverCard: (def: CardDefinition | null, inst?: CardInstance) => void;
}

export const HandFan: React.FC<HandFanProps> = ({
  cards,
  catalog,
  scanMap,
  allowRemoteImages = false,
  playableIds,
  selectedId,
  onCardClick,
  onCardDragStart,
  onCardDragEnd,
  onHoverCard,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const count = cards.length;
  const needsScroll = count > 8;

  const scrollByAmount = (delta: number) => {
    scrollerRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!scrollerRef.current) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      scrollerRef.current.scrollLeft += e.deltaY;
    }
  };

  return (
    <div className="relative flex items-end justify-center h-[168px] px-10 select-none">
      {needsScroll && (
        <button
          onClick={() => scrollByAmount(-240)}
          aria-label="Scroll hand left"
          className="absolute left-1.5 bottom-12 z-30 p-2 rounded-full bg-[#131823]/95 hover:bg-slate-700 border border-slate-600 text-slate-200 shadow-lg cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      )}

      <div
        ref={scrollerRef}
        onWheel={handleWheel}
        className={`flex items-end overflow-x-auto no-scrollbar pt-8 pb-2 px-4 max-w-full ${
          needsScroll ? 'justify-start' : 'justify-center'
        }`}
      >
        {cards.length === 0 ? (
          <div className="text-xs text-slate-500 italic pb-10">Hand is empty</div>
        ) : (
          cards.map((inst, idx) => {
            const def = catalog[inst.cardCode];
            if (!def) return null;
            const isPlayable = playableIds.has(inst.instanceId);
            const isSelected = selectedId === inst.instanceId;

            // Gentle fan angle & arc for <= 10 cards, flatter when scrolling large hands
            const mid = (count - 1) / 2;
            const offset = idx - mid;
            const angle = count <= 10 ? Math.max(-10, Math.min(10, offset * 2.1)) : 0;
            const arcY = count <= 10 ? Math.abs(offset) * 3 : 0;
            const overlapMargin = idx === 0 ? 0 : count > 9 ? -22 : -14;

            return (
              <motion.div
                key={inst.instanceId}
                style={{
                  marginLeft: overlapMargin,
                  zIndex: isSelected ? 40 : idx + 1,
                }}
                initial={{ opacity: 0, y: 24 }}
                animate={{
                  opacity: 1,
                  y: isSelected ? -26 : arcY,
                  rotate: isSelected ? 0 : angle,
                }}
                whileHover={{
                  y: -28,
                  rotate: 0,
                  scale: 1.08,
                  zIndex: 45,
                  transition: { type: 'spring', stiffness: 420, damping: 26 },
                }}
                className="shrink-0 origin-bottom"
              >
                <CardVisual
                  def={def}
                  instance={inst}
                  scanMap={scanMap}
                  allowRemoteImages={allowRemoteImages}
                  size="sm"
                  playable={isPlayable}
                  selected={isSelected}
                  draggable={isPlayable}
                  onDragStart={(e) => onCardDragStart(inst, e)}
                  onDragEnd={onCardDragEnd}
                  onClick={(e) => onCardClick(inst, e)}
                  onMouseEnter={() => onHoverCard(def, inst)}
                  onMouseLeave={() => onHoverCard(null)}
                />
              </motion.div>
            );
          })
        )}
      </div>

      {needsScroll && (
        <button
          onClick={() => scrollByAmount(240)}
          aria-label="Scroll hand right"
          className="absolute right-1.5 bottom-12 z-30 p-2 rounded-full bg-[#131823]/95 hover:bg-slate-700 border border-slate-600 text-slate-200 shadow-lg cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
