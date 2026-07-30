/** 与 backend/app/data/personality_meta.py 对齐 */

export type PersonalityScores = {
  o: number;
  c: number;
  e: number;
  a: number;
  n: number;
};

export type PersonalityDimension = {
  code: string;
  name: string;
  english: string;
  score: number;
  general: string;
  band_text: string;
  /** 很低 / 偏低 / 中等 / 偏高 / 很高 */
  band_label: string;
};

const BAND_LABELS = ["很低", "偏低", "中等", "偏高", "很高"] as const;

const META: Record<
  string,
  { name: string; english: string; general: string; bands: string[] }
> = {
  O: {
    name: "开放性",
    english: "Openness to Experience",
    general: "较低分表示更偏好熟悉和传统的方式，较高分表示更开放、更有创造性和好奇心。",
    bands: [
      "你强烈偏好熟悉的方法和传统思维。",
      "你有些偏好熟悉的方法和传统思维。",
      "你能在创新和传统之间保持平衡。",
      "你通常乐于接受新体验，有创造力，并且具有智识好奇心。",
      "你非常乐于接受新体验，非常有创造力，并且具有强烈的智识好奇心。",
    ],
  },
  C: {
    name: "尽责性",
    english: "Conscientiousness",
    general: "较低分表示较不严谨、较随性，较高分表示更有条理、更自律。",
    bands: [
      "你非常自发且灵活，强烈偏好适应变化，而不是严格计划。",
      "你有些自发且灵活，通常更偏好适应变化，而不是严格计划。",
      "你在结构性和灵活性之间保持平衡。",
      "你通常有条理且自律，偏好结构化、系统化的方法。",
      "你非常有条理且自律，强烈偏好结构化、系统化的方法。",
    ],
  },
  E: {
    name: "外向性",
    english: "Extraversion",
    general: "较低分表示更内向，较高分表示更外向。",
    bands: [
      "你非常内向，强烈偏好独处和安静环境，而不是社交互动。",
      "你有些内向，通常更喜欢独处，但也能接受有限的社交互动。",
      "你的社交倾向较为平衡，既能适应社交场合，也能适应独处。",
      "你有些外向，通常会寻求社交互动，并且在群体中较有活力。",
      "你非常外向，强烈寻求社交互动，非常有活力且外向。",
    ],
  },
  A: {
    name: "宜人性",
    english: "Agreeableness",
    general: "较低分表示更具对抗性、较不信任他人，较高分表示更友善、更愿意合作。",
    bands: [
      "你非常竞争和怀疑，强烈优先考虑自身利益，并且倾向于对抗。",
      "你倾向于竞争和怀疑，通常更优先考虑自身利益。",
      "你能较好地平衡合作与自我主张。",
      "你通常合作且信任他人，重视和谐与他人的福祉。",
      "你非常合作且信任他人，强烈重视和谐与他人的福祉。",
    ],
  },
  N: {
    name: "情绪敏感",
    english: "Neuroticism",
    general: "较低分表示情绪更稳定，较高分表示更容易焦虑、紧张或情绪敏感。",
    bands: [
      "你情绪非常稳定且有韧性，在压力下也能非常冷静。",
      "你情绪较稳定且有韧性，通常能在压力下保持冷静。",
      "你具有中等程度的情绪稳定性，会有正常的压力反应。",
      "你有些情绪敏感，更频繁地体验担忧和压力。",
      "你非常情绪敏感，非常频繁地体验担忧和压力。",
    ],
  },
};

/** 雷达图与列表统一轴序：开放 → 尽责 → 外向 → 宜人 → 情绪敏感 */
export const DIMENSION_ORDER = ["O", "C", "E", "A", "N"] as const;

export function bandIndex(score: number): number {
  if (score <= 1.5) return 0;
  if (score < 2.5) return 1;
  if (score < 3.5) return 2;
  if (score < 4.5) return 3;
  return 4;
}

export function bandLabel(score: number): string {
  return BAND_LABELS[bandIndex(score)];
}

export function buildDimension(code: string, score: number): PersonalityDimension {
  const meta = META[code];
  const idx = bandIndex(score);
  return {
    code,
    name: meta?.name ?? code,
    english: meta?.english ?? "",
    score,
    general: meta?.general ?? "",
    band_text: meta?.bands[idx] ?? "",
    band_label: BAND_LABELS[idx],
  };
}

export function dimensionsFromScores(scores: PersonalityScores): PersonalityDimension[] {
  const map: Record<string, number> = {
    O: scores.o,
    C: scores.c,
    E: scores.e,
    A: scores.a,
    N: scores.n,
  };
  return DIMENSION_ORDER.map((code) => buildDimension(code, map[code] ?? 0));
}

export function normalizeAdminDimensions(
  dims: {
    code: string;
    name: string;
    english: string;
    score: number;
    general: string;
    band_text: string;
  }[],
): PersonalityDimension[] {
  const byCode = new Map(dims.map((d) => [d.code.toUpperCase(), d]));
  return DIMENSION_ORDER.map((code) => {
    const d = byCode.get(code);
    if (!d) return buildDimension(code, 0);
    return {
      code: d.code,
      name: code === "N" ? "情绪敏感" : d.name,
      english: d.english,
      score: d.score,
      general: d.general,
      band_text: d.band_text,
      band_label: bandLabel(d.score),
    };
  });
}
