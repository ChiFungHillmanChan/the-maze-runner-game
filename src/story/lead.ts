// §6's "Lead a chasing Husk away from a person" (+2; beta 15d), as the smallest true reading: a Husk chasing you came
// within LEAD_NEAR of a person, and you kept it chasing you until it was LEAD_FAR from them. That is one lead, logged
// with the person as its subject; each Husk pays once a night for each person (the rule pays every entry). A Husk that
// stops chasing before it is far loses the lead. Pure: the night's Husks and the people as shown come in each step.

/** Metres from a person that a chasing Husk counts as on them. */
export const LEAD_NEAR = 8;
/** Metres from that person the Husk must still be chasing you at for the lead to count. */
export const LEAD_FAR = 25;

export interface LeadHusk {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly mode: string;
}

export interface LeadPerson {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

/** A night's leads: which person each chasing Husk was near, and the leads already paid. */
export interface LeadState {
  near: Map<number, string>;
  paid: Set<string>;
}

export const newLead = (): LeadState => ({ near: new Map(), paid: new Set() });

/** One step: the people led away from this step (each once a night a Husk), in the Husks' order. */
export function leadStep(s: LeadState, husks: readonly LeadHusk[], people: readonly LeadPerson[]): string[] {
  const led: string[] = [];
  for (const h of husks) {
    if (h.mode !== 'chase') {
      s.near.delete(h.id);
      continue;
    }
    const was = s.near.get(h.id);
    if (was !== undefined) {
      const p = people.find((q) => q.id === was);
      if (p === undefined || Math.hypot(h.x - p.x, h.z - p.z) < LEAD_FAR) continue;
      s.near.delete(h.id);
      const key = `${h.id}|${was}`;
      if (!s.paid.has(key)) {
        s.paid.add(key);
        led.push(was);
      }
      continue;
    }
    let best: string | null = null, bestD = LEAD_NEAR;
    for (const p of people) {
      const d = Math.hypot(h.x - p.x, h.z - p.z);
      if (d <= bestD && !s.paid.has(`${h.id}|${p.id}`)) {
        bestD = d;
        best = p.id;
      }
    }
    if (best !== null) s.near.set(h.id, best);
  }
  return led;
}
