/**
 * DealCardPanel — Live deal info extracted from the in-progress conversation.
 *
 * Pure UI mirror of the in-memory ConversationMemory.dealCard on the main side.
 * Cleared automatically when the call stops (main process emits null).
 */

import { useEffect, useState } from 'react';
import { Briefcase, ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import type { DealCard } from '../types';

export function DealCardPanel() {
  const [card, setCard] = useState<DealCard | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  // Subscribe to deal card updates from main
  useEffect(() => {
    if (!window.copilot?.conversation) return;

    // Initial fetch in case the panel mounts mid-call
    window.copilot.conversation.getDealCard().then((c) => {
      if (c) setCard(c);
    });

    const unsubscribe = window.copilot.conversation.onDealCardUpdated((updated) => {
      // Main sends null on call stop / reset
      setCard(updated || null);
    });

    return () => unsubscribe();
  }, []);

  const isEmpty =
    !card ||
    (!card.company &&
      !card.industry &&
      !card.decisionMaker &&
      !card.budget &&
      card.painPoints.length === 0 &&
      card.discussedServices.length === 0 &&
      card.objectionsRaised.length === 0 &&
      card.interestedIn.length === 0 &&
      card.nextSteps.length === 0);

  // Don't render anything when memory is empty — keeps UI clean before any context exists
  if (isEmpty) return null;

  return (
    <div className="border-t border-white/10 bg-white/5">
      {/* Header */}
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-white/70 hover:text-white/90 hover:bg-white/5 transition-colors"
      >
        <span className="flex items-center gap-2">
          <Briefcase size={12} />
          Deal Card
          <span className="text-[10px] text-white/40 font-normal">live</span>
        </span>
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              window.copilot.conversation.reset();
            }}
            title="Reset deal card (won't reset rolling summary)"
            className="p-0.5 text-white/40 hover:text-red-400 transition-colors"
          >
            <Trash2 size={11} />
          </button>
          {collapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
        </span>
      </button>

      {/* Body */}
      {!collapsed && card && (
        <div className="px-3 pb-3 pt-1 text-[11px] text-white/80 space-y-1.5">
          {card.company && (
            <Row label="Company" value={card.company} />
          )}
          {card.industry && <Row label="Industry" value={card.industry} />}
          {card.decisionMaker && <Row label="Decision Maker" value={card.decisionMaker} />}
          {card.budget && <Row label="Budget" value={card.budget} />}

          {card.painPoints.length > 0 && (
            <ListRow label="Pain Points" items={card.painPoints} color="amber" />
          )}
          {card.discussedServices.length > 0 && (
            <ListRow
              label="Services Discussed"
              items={card.discussedServices}
              color="emerald"
            />
          )}
          {card.interestedIn.length > 0 && (
            <ListRow label="Interested In" items={card.interestedIn} color="sky" />
          )}
          {card.objectionsRaised.length > 0 && (
            <ListRow label="Objections" items={card.objectionsRaised} color="rose" />
          )}
          {card.nextSteps.length > 0 && (
            <ListRow label="Next Steps" items={card.nextSteps} color="violet" />
          )}
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-1.5">
      <span className="text-white/40 shrink-0">{label}:</span>
      <span className="text-white/90 break-words">{value}</span>
    </div>
  );
}

function ListRow({
  label,
  items,
  color,
}: {
  label: string;
  items: string[];
  color: 'amber' | 'emerald' | 'sky' | 'rose' | 'violet';
}) {
  const colorMap = {
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/20',
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/20',
    sky: 'bg-sky-500/15 text-sky-300 border-sky-500/20',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/20',
    violet: 'bg-violet-500/15 text-violet-300 border-violet-500/20',
  };

  return (
    <div>
      <div className="text-white/40 mb-1">{label}:</div>
      <div className="flex flex-wrap gap-1">
        {items.map((item, i) => (
          <span
            key={i}
            className={`px-1.5 py-0.5 rounded border text-[10px] ${colorMap[color]}`}
          >
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}
