const numberWords: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  nol: 0,
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
  sebelas: 11,
  seratus: 100,
  seribu: 1_000,
};
const scales: Record<string, number> = {
  hundred: 100,
  ratus: 100,
  thousand: 1_000,
  ribu: 1_000,
  million: 1_000_000,
  juta: 1_000_000,
  billion: 1_000_000_000,
  miliar: 1_000_000_000,
};
const ordinalWords: Record<string, number> = { first: 1, second: 2, third: 3 };
const numberWord = [
  ...Object.keys(numberWords),
  ...Object.keys(scales),
  ...Object.keys(ordinalWords),
].join("|");
const digits = String.raw`(?:Rp\s*)?[+-]?\d+(?:[.,]\d+)*(?:st|nd|rd|th)?`;
const spelledNumber = String.raw`(?:${numberWord})(?:[- ]+(?:(?:and|dan) )?(?:${numberWord}|puluh|belas))*`;
const numberPattern = new RegExp(
  String.raw`(?<![\p{L}\d])(?:${digits}|${spelledNumber})(?![\p{L}\d])`,
  "giu"
);
const weekdays = String.raw`Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Senin|Selasa|Rabu|Kamis|Jumat|Sabtu|Minggu`;
const months = String.raw`January|February|April|June|July|August|September|October|November|December|Januari|Februari|Maret|Mei|Juni|Juli|Agustus|Oktober|Desember`;
const datePattern = new RegExp(
  String.raw`\b(?:${weekdays}|${months}|yesterday|today|tomorrow|this weekend|kemarin|besok|lusa|akhir pekan ini)\b`,
  "giu"
);
const correctionMarker = String.raw`[,;—]\s*(?:eh|maksud(?:nya| saya)|I mean|correction)[:,]?\s*`;
const corrections = [weekdays, `${digits}|${spelledNumber}`].map(
  (value) => new RegExp(String.raw`\b(?:${value})\b${correctionMarker}(?=(?:${value})\b)`, "giu")
);
const identityPattern =
  /(?:https?:\/\/|www\.)[^\s<>"`]+|[\w.+-]+@[\w.-]+\.\w+|(?<=^|\s)@[\w.-]+|\b[A-Z]{2,}(?:[A-Z\d_-]+)?\b/gu;
const titledNamePattern = /\b(?:Kak|Pak|Ibu|Bu|Mas|Mbak|Dr\.?|Mr\.?|Ms\.?)\s+\p{L}+/giu;
const negationPattern =
  /\b(?:not|no|never|without|cannot|\w+n['’]t|tidak|tak|bukan|jangan|tanpa|nggak|enggak|belum)\b/giu;
const prerequisitePattern =
  /\b(?:if|provided that|as long as|on condition that|jika|kalau|apabila|dengan syarat)\b/giu;
const exceptionPattern = /\b(?:unless|except|kecuali)\b/giu;
const beforePattern = /\b(?:before|sebelum)\b/giu;
const afterPattern = /\b(?:after|setelah|sesudah)\b/giu;
const conditionalFunctionWords = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "be",
  "gets",
  "it",
  "you",
  "we",
  "he",
  "she",
  "they",
  "yang",
  "ini",
  "itu",
  "sudah",
  "telah",
]);
const negatedNumber = new RegExp(
  String.raw`${negationPattern.source}\s+(?=${numberPattern.source})`,
  "giu"
);
const unitPattern =
  /^(?:\s*)(%|percent\b|persen\b|minutes?\b|menit\b|hours?\b|jam\b|days?\b|hari\b)/iu;
const units: Record<string, string> = {
  "%": "%",
  percent: "%",
  persen: "%",
  minute: "minute",
  minutes: "minute",
  menit: "minute",
  hour: "hour",
  hours: "hour",
  jam: "hour",
  day: "day",
  days: "day",
  hari: "day",
};

function numberValue(value: string): string {
  const token = value.toLowerCase().replace(/^rp\s*/u, "");
  if (/^[+-]?\d/u.test(token)) {
    const plain = token.replace(/(?:st|nd|rd|th)$/u, "");
    if (/^[+-]?\d{1,3}(?:[.,]\d{3})+$/u.test(plain)) return plain.replace(/[.,]/gu, "");
    return plain.replace(",", ".");
  }

  if (token in ordinalWords) return String(ordinalWords[token]);
  let total = 0;
  let group = 0;
  let units: number | null = null;
  let lastScale = Number.POSITIVE_INFINITY;
  for (const word of token.split(/[- ]+/u)) {
    if (word === "and" || word === "dan") continue;
    if (word === "puluh" || word === "belas") {
      if (units === null || units >= 10) return token;
      units = word === "puluh" ? units * 10 : units + 10;
      continue;
    }
    const scale = scales[word];
    if (scale === 100) {
      if (group !== 0 || units === null || units >= 10) return token;
      group = units * scale;
      units = null;
      continue;
    }
    if (scale) {
      if (scale >= lastScale || (group === 0 && units === null)) return token;
      lastScale = scale;
      total += (group + (units ?? 0)) * scale;
      group = 0;
      units = null;
      continue;
    }
    const number = numberWords[word] ?? ordinalWords[word];
    if (number === 1_000) {
      if (lastScale <= 1_000 || group !== 0 || units !== null) return token;
      lastScale = 1_000;
      total += 1_000;
    } else if (number === 100) {
      if (group !== 0 || units !== null) return token;
      group = 100;
    } else if (units === null) {
      units = number;
    } else if (units >= 20 && units % 10 === 0 && number < 10) {
      units += number;
    } else {
      // Adjacent digits can be a code or a list. Do not mistake them for a sum.
      return token;
    }
  }
  return String(total + group + (units ?? 0));
}

function matchTokens(text: string, pattern: RegExp, normalize: (token: string) => string) {
  return Array.from(text.matchAll(pattern), ([token]) => normalize(token));
}

function numberTokens(text: string): string[] {
  const negatedStarts = new Set(
    Array.from(text.matchAll(negatedNumber), ({ index, 0: negation }) => index + negation.length)
  );
  return Array.from(text.matchAll(numberPattern), ({ index, 0: number }) => {
    const unit = text
      .slice(index + number.length)
      .match(unitPattern)?.[1]
      .toLowerCase();
    return `${negatedStarts.has(index) ? "not " : ""}${numberValue(number)} ${unit ? units[unit] : ""}`;
  });
}

function sameTokens(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((token, index) => token === right[index]);
}

function conditionAnchors(text: string, pattern: RegExp): string[] {
  return Array.from(text.matchAll(pattern), ({ index, 0: marker }) => {
    const clause = text.slice(index + marker.length).split(/[,.!?;:\n]/u, 1)[0];
    return (clause.toLowerCase().match(/\p{L}+/gu) ?? [])
      .filter((word) => !conditionalFunctionWords.has(word))
      .slice(0, 2)
      .join(" ");
  });
}

function containsToken(text: string, term: string): boolean {
  const escaped = term
    .normalize("NFKC")
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return (
    !!escaped && new RegExp(String.raw`(?<![\p{L}\d])${escaped}(?![\p{L}\d])`, "iu").test(text)
  );
}

/** Flags detectable changes to protected details before inserting model output. */
export function hasUcapikaCleanupIntegrityRisk(
  original: string,
  cleaned: string,
  dictionary: readonly string[] = []
): boolean {
  const source = original.normalize("NFKC");
  const output = cleaned.normalize("NFKC");
  if (!output.trim()) return true;
  const resolvedSource = corrections.reduce((text, pattern) => text.replace(pattern, ""), source);
  const identity = (value: string) => value.replace(/[.,;:!?]+$/u, "");
  const date = (value: string) => value.toLowerCase();
  return (
    !sameTokens(numberTokens(resolvedSource), numberTokens(output)) ||
    !sameTokens(
      matchTokens(resolvedSource, datePattern, date),
      matchTokens(output, datePattern, date)
    ) ||
    !sameTokens(
      matchTokens(source, identityPattern, identity),
      matchTokens(output, identityPattern, identity)
    ) ||
    !sameTokens(
      matchTokens(source, titledNamePattern, date),
      matchTokens(output, titledNamePattern, date)
    ) ||
    [negationPattern, beforePattern, afterPattern].some(
      (pattern) => [...source.matchAll(pattern)].length !== [...output.matchAll(pattern)].length
    ) ||
    [prerequisitePattern, exceptionPattern].some(
      (pattern) => !sameTokens(conditionAnchors(source, pattern), conditionAnchors(output, pattern))
    ) ||
    dictionary.some((entry) => containsToken(source, entry) && !containsToken(output, entry))
  );
}
