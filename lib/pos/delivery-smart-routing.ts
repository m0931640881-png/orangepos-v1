export interface DeliveryCategoryRule {
  /** Stable, caller-owned identifier; not tied to any Product model. */
  id: string;
  /** Display name, which callers may map to their configured category. */
  name: string;
  /** Positive ending patterns. A leading `-` marks a negative ending pattern. */
  suffixes: readonly string[];
  /** Optional negative ending patterns (with or without a leading `-`). */
  excludeSuffixes?: readonly string[];
}

export interface ClassifiedDeliveryItem {
  id: string;
  name: string;
}

/** Taiwan food-service starter categories; map `name` to configured categories as needed. */
export const DEFAULT_DELIVERY_RULES: readonly DeliveryCategoryRule[] = [
  {
    id: "soup-hotpot",
    name: "湯／鍋",
    suffixes: ["魚丸湯", "牛肉湯", "酸辣湯", "火鍋", "湯", "鍋", "羹"],
  },
  {
    id: "rice-staples",
    name: "飯／主食",
    suffixes: ["炒飯", "燴飯", "滷肉飯", "雞肉飯", "便當", "丼飯", "粥", "飯", "麵包", "饅頭"],
    excludeSuffixes: ["湯", "鍋"],
  },
  {
    id: "noodles",
    name: "麵",
    suffixes: ["烏龍麵", "義大利麵", "刀削麵", "米粉", "河粉", "米線", "拉麵", "麵", "粉"],
  },
  {
    id: "fried-snacks",
    name: "炸物／點心",
    suffixes: ["鹽酥雞", "雞排", "薯條", "甜不辣", "炸物", "點心", "小吃", "炸雞", "炸"],
  },
  {
    id: "drinks",
    name: "飲品",
    suffixes: ["珍珠奶茶", "柳橙汁", "果汁", "豆漿", "奶茶", "咖啡", "汽水", "烏龍茶", "紅茶", "綠茶", "飲料", "茶", "飲"],
  },
  {
    id: "sides-vegetables",
    name: "小菜／青菜",
    suffixes: ["燙青菜", "炒青菜", "滷味", "海帶", "豆干", "豆腐", "小菜", "青菜", "泡菜"],
  },
] as const;

export type DeliveryRules = readonly DeliveryCategoryRule[];

const BRACKET_CONTENT = /[（(\[【{〔［].*?[）)\]】}〕］]/g;
const WHITESPACE = /\s+/g;

/** Removes bracketed annotations and whitespace for matching/splitting. */
export function normalizeDeliveryItemName(name: string): string {
  return name.replace(BRACKET_CONTENT, "").replace(WHITESPACE, "").trim();
}

function cleanPattern(pattern: string): string {
  return normalizeDeliveryItemName(pattern.replace(/^-/, ""));
}

function ruleExcludes(rule: DeliveryCategoryRule, normalizedName: string): boolean {
  const negatives = [
    ...(rule.excludeSuffixes ?? []),
    ...rule.suffixes.filter((suffix) => suffix.startsWith("-")),
  ];
  return negatives.some((suffix) => {
    const ending = cleanPattern(suffix);
    return ending.length > 0 && normalizedName.endsWith(ending);
  });
}

/** Classifies a name by its longest matching ending pattern, or returns null. */
export function classifyDeliveryItem(
  name: string,
  rules: DeliveryRules = DEFAULT_DELIVERY_RULES,
): ClassifiedDeliveryItem | null {
  const normalizedName = normalizeDeliveryItemName(name);
  if (!normalizedName) return null;

  const candidates = rules
    .flatMap((rule, ruleIndex) =>
      rule.suffixes
        .filter((suffix) => !suffix.startsWith("-"))
        .map((suffix) => ({ rule, ruleIndex, suffix: cleanPattern(suffix) })),
    )
    .filter((candidate) => candidate.suffix.length > 0 && normalizedName.endsWith(candidate.suffix))
    .sort((a, b) => b.suffix.length - a.suffix.length || a.ruleIndex - b.ruleIndex);

  for (const { rule } of candidates) {
    if (!ruleExcludes(rule, normalizedName)) {
      return { id: rule.id, name: rule.name };
    }
  }
  return null;
}

// “加” is a combo separator, except in common preparation/taste notes such as 加辣/加冰.
const COMBO_SEPARATOR = /\+|＋|&|／|\/|附|加(?!辣|冰|糖|料|醬|鹽|蔥|蒜)/g;

/**
 * Returns normalized combo parts only when every part has a category match.
 * Returns null for ordinary names, taste notes, or partially unclassified combos.
 */
export function splitDeliveryCombo(
  name: string,
  rules: DeliveryRules = DEFAULT_DELIVERY_RULES,
): string[] | null {
  const normalizedName = normalizeDeliveryItemName(name);
  if (!normalizedName || !COMBO_SEPARATOR.test(normalizedName)) return null;
  COMBO_SEPARATOR.lastIndex = 0;

  const parts = normalizedName.split(COMBO_SEPARATOR).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2 || !parts.every((part) => classifyDeliveryItem(part, rules))) return null;
  return parts;
}
