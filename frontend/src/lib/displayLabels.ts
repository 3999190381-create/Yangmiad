import labels from "../../../shared/display-labels.json";

type LabelGroup = Record<string, string>;

export function displayLabel(group: keyof typeof labels, value: unknown, fallback = "—"): string {
  const key = value == null ? "" : String(value);
  return (labels[group] as LabelGroup)[key] || (key ? `${fallback}（${key}）` : fallback);
}

export const displayLabels = labels;
