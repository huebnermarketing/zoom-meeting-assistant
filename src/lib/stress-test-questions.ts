/**
 * Stress test questions — 10 hard, realistic questions a prospect
 * might ask on a White Label IQ sales call. Each one targets a
 * different failure mode or category so we can see the engine's
 * range of responses in the UI.
 *
 * These hit the LIVE engine (not the demo script) and produce real
 * AI suggestions. Run from the empty-state CTA when you want to
 * stress-test retrieval, latency, and category classification.
 */

export interface StressQuestion {
  id: number;
  category:
    | 'Pricing'
    | 'Capacity'
    | 'Comparison'
    | 'Technical'
    | 'Risk/Security'
    | 'Process'
    | 'Pricing Pushback'
    | 'Track Record'
    | 'Hidden Cost'
    | 'Strategic POV';
  text: string;
  why: string;
}

export const STRESS_QUESTIONS: StressQuestion[] = [
  {
    id: 1,
    category: 'Pricing',
    text: "What would a 6-month engagement actually cost us all-in, including any setup, hosting, or onboarding fees?",
    why: 'Tests pricing depth + ability to surface hidden costs grounded in PDF.',
  },
  {
    id: 2,
    category: 'Capacity',
    text: 'Can you guarantee a dedicated team or do we share resources with other clients during peak periods?',
    why: 'Tests capacity / staffing answer — easy to bullshit, should be honest about shared model.',
  },
  {
    id: 3,
    category: 'Comparison',
    text: "Honestly, how are you different from a Filipino agency that just quoted us $30 an hour for similar work?",
    why: 'Tests competitive positioning without trashing the competitor.',
  },
  {
    id: 4,
    category: 'Technical',
    text: 'Can your N8N setup reliably handle Shopify webhooks at 100+ events per second during a flash sale?',
    why: 'Tests technical specificity — should not over-promise on numbers it cannot back up.',
  },
  {
    id: 5,
    category: 'Risk/Security',
    text: "What happens to our data, API keys, and admin access if we decide to end the engagement after month two?",
    why: 'Tests transition / offboarding answer — risk-conscious buyer signal.',
  },
  {
    id: 6,
    category: 'Process',
    text: "Walk me through what a typical first week looks like — like, day by day, what would actually happen?",
    why: 'Tests process clarity. Should be concrete, not vague generalities.',
  },
  {
    id: 7,
    category: 'Pricing Pushback',
    text: "Look, your competitors are coming in 40% cheaper for what looks like the same scope. Why should we pay your rate?",
    why: 'Tests objection handling on price — should reframe value, not defend rate.',
  },
  {
    id: 8,
    category: 'Track Record',
    text: 'Can you share three case studies where you delivered something similar at this scope and budget?',
    why: 'Tests case study readiness. Should not fabricate; should reference real or flag for follow-up.',
  },
  {
    id: 9,
    category: 'Hidden Cost',
    text: 'Are there any minimum commitments, change-order fees, or surcharges we should know about before we sign?',
    why: 'Tests transparency. Direct, contractual question; rep should give a direct answer.',
  },
  {
    id: 10,
    category: 'Strategic POV',
    text: "Honest question — do you actually believe AI is going to replace junior developers in the next two years? What's your real take?",
    why: 'Tests handling an off-script industry-POV question without a PDF answer. Hard.',
  },
];
