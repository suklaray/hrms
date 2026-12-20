function underOneHundred(value: number): string {
  const ones = [
    "",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
  ];
  const tens = [
    "",
    "",
    "twenty",
    "thirty",
    "forty",
    "fifty",
    "sixty",
    "seventy",
    "eighty",
    "ninety",
  ];

  if (value < 20) return ones[value];
  return `${tens[Math.floor(value / 10)]}${value % 10 ? ` ${ones[value % 10]}` : ""}`;
}

function underOneThousand(value: number): string {
  const hundreds = Math.floor(value / 100);
  const remainder = value % 100;
  return [
    hundreds ? `${underOneHundred(hundreds)} hundred` : "",
    remainder ? underOneHundred(remainder) : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function formatIndianCurrencyInWords(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Amount must be a non-negative finite number.");
  }

  const rounded = Math.round((amount + Number.EPSILON) * 100);
  let rupees = Math.floor(rounded / 100);
  const paise = rounded % 100;
  const groups: Array<[number, string]> = [
    [10_000_000, "crore"],
    [100_000, "lakh"],
    [1_000, "thousand"],
    [1, ""],
  ];
  const words: string[] = [];

  for (const [unit, label] of groups) {
    const count = Math.floor(rupees / unit);
    if (!count) continue;
    rupees %= unit;
    words.push(`${underOneThousand(count)}${label ? ` ${label}` : ""}`);
  }

  const paiseWords = paise
    ? ` and ${underOneHundred(paise)} paise`
    : "";
  return `Rupees ${words.join(" ") || "zero"}${paiseWords} only`;
}
