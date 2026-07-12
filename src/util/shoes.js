import { MI } from './format.js';

/*
 * Derived shoe numbers. Mileage accrues only from assigned activities (§4).
 * A retired shoe's mileage is naturally frozen: retirement blocks new
 * assignments in the UI, and history is never rewritten.
 */
export function shoeStats(shoe, activities, now = Date.now()) {
  let meters = 0;
  let last30 = 0;
  let lastUsed = null;
  for (const a of activities) {
    if (a.shoeId !== shoe.id) continue;
    meters += a.distance;
    if (a.startTime !== null) {
      if (now - a.startTime <= 30 * 86400000) last30 += a.distance;
      if (lastUsed === null || a.startTime > lastUsed) lastUsed = a.startTime;
    }
  }
  const miles = meters / MI;
  const thresholdMi = shoe.thresholdMi ?? 400;
  const pct = thresholdMi > 0 ? miles / thresholdMi : 0;
  const costPerMile =
    shoe.price != null && miles > 0.5 ? shoe.price / miles : null;

  // Projected retirement at the current 30-day usage rate.
  let projectedRetirement = null;
  if (shoe.status !== 'retired' && last30 > 0 && miles < thresholdMi) {
    const milesPerDay = last30 / MI / 30;
    projectedRetirement = now + ((thresholdMi - miles) / milesPerDay) * 86400000;
  }

  return { meters, miles, thresholdMi, pct, costPerMile, projectedRetirement, lastUsed };
}

export function shoeDisplayName(shoe) {
  return (
    shoe.nickname ||
    [shoe.brand, shoe.model].filter(Boolean).join(' ') ||
    'Unnamed shoe'
  );
}
