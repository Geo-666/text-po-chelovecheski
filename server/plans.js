const PLANS = Object.freeze({
  free: Object.freeze({ texts: 1, maxChars: 5000, days: null }),
  single: Object.freeze({ texts: 1, maxChars: 50000, days: 30 }),
  session: Object.freeze({ texts: 5, maxChars: 50000, days: 30 }),
  term: Object.freeze({ texts: 10, maxChars: 50000, days: 120 }),
  halfyear: Object.freeze({ texts: 15, maxChars: 50000, days: 180 }),
});

export function getPlanDefinition(name) {
  return Object.hasOwn(PLANS, name) ? PLANS[name] : null;
}
