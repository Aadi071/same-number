// Reads German numbers: 1.234,56 € and 1,3 Mio. €
const SCALES = { Tsd: 1e3, Mio: 1e6, Mrd: 1e9 };

export default {
  name: "german",
  parse(text) {
    const found = /^(-?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?\s*(?:(Tsd|Mio|Mrd)\.?)?\s*(€|%)?$/.exec(text);
    if (!found) return null;
    const [, minus, whole, decimals = "", scale, unit] = found;
    // The last digit that is shown decides how far the number can be off.
    const step = (SCALES[scale] ?? 1) / 10 ** decimals.length;
    const value = Number(whole.replaceAll(".", "") + decimals) * step * (minus ? -1 : 1);
    return { low: value - step / 2, high: value + step / 2, unit: unit === "€" ? "EUR" : unit };
  },
};
