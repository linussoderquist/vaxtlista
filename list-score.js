/* Transparent planning weights, version 4. These are editorial choices. */
(function(root) {
  "use strict";
  const riskWeights = {NK:0, LO:2, PH:5, HI:10, SE:15};
  const redlistWeights = {NA:0, DD:0, NE:0, EX:0, LC:0, NT:2, VU:4, EN:6, CR:8, EW:8, RE:8};
  const dispersalWeights = {
    Bird: 4, // Bär och frukt som äts av fåglar eller andra fruktätare.
    Adh: 0, AirD: 0, AirP: 0, AirW: 0, Expl: 0, Myr: 0, Passive: 0, Veg: 0, Water: 0
  };
  function redlistPoints(category) {
    const code = String(category ?? '').trim().toUpperCase();
    return Object.hasOwn(redlistWeights, code) ? redlistWeights[code] : null;
  }
  function ordinal(value, max) {
    if (typeof value !== "number" && typeof value !== "string") return null;
    if (String(value).trim() === "") return null;
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= max
      ? n ** 2 : null;
  }
  function appearance(total) {
    if (total < 0) return {state:"negative", border:"#a13e32", background:"#ecd2b9", color:"#7b2b25"};
    if (total === 0) return {state:"neutral", border:"#85745a", background:"#ece0c4", color:"#514331"};
    const strength = total / (total + 26);
    return {state:"positive", border:`hsl(138, ${24 + 24 * strength}%, ${32 - 16 * strength}%)`,
      background:`hsl(138, ${25 + 14 * strength}%, ${34 - 15 * strength}%)`, color:"#fff4d8"};
  }
  function calculate(entries) {
    const unique = new Map();
    for (const entry of entries) if (!unique.has(entry.key)) unique.set(entry.key, entry);
    const items = [...unique.values()].map(entry => {
      const risk = Object.hasOwn(riskWeights, entry.risk) ? riskWeights[entry.risk] : 0;
      const excluded = Boolean(risk > 0 || entry.national || entry.eu || entry.futureEU);
      const associated = excluded ? 0 : ordinal(entry.associated, 8);
      const nectar = excluded ? 0 : ordinal(entry.nectar, 7);
      const redlist = excluded ? 0 : redlistPoints(entry.redlistCategory);
      const vector = typeof entry.dispersalVector === "string" ? entry.dispersalVector.trim() : "";
      const vectorPoints = Object.hasOwn(dispersalWeights, vector) ? dispersalWeights[vector] : null;
      const fruitFood = excluded ? 0 : vectorPoints;
      const penalty = Math.max(risk, entry.national ? 20 : 0, entry.eu ? 30 : 0);
      const total = (associated ?? 0) + (nectar ?? 0) + (redlist ?? 0) + (fruitFood ?? 0) - penalty;
      return {...entry, excluded, associated, nectar, redlist, fruitFood, penalty, total};
    });
    const sum = field => items.reduce((total, item) => total + (item[field] ?? 0), 0);
    return {items, associated:sum("associated"), nectar:sum("nectar"), redlist:sum("redlist"),
      fruitFood:sum("fruitFood"), penalty:sum("penalty"), total:sum("total"),
      missing:items.filter(item => !item.excluded && [item.associated, item.nectar, item.redlist, item.fruitFood].includes(null)).length,
      excluded:items.filter(item => item.excluded).length,
      listed:items.filter(item => item.eu || item.national || item.futureEU).length,
      imputed:items.filter(item => !item.excluded && item.nectar !== null && item.imputed).length};
  }
  root.PlantListScore = {calculate, riskWeights, redlistWeights, dispersalWeights, redlistPoints, ordinal, appearance};
  if (typeof module !== "undefined") module.exports = root.PlantListScore;
})(globalThis);
