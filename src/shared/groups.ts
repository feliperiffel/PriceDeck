import type { BaseUnit } from './quantity.ts';
import { capitalize, fold } from './text.ts';
import type { Group } from './types.ts';

interface Candidate {
  name: string;
  tags: string[];
  baseUnit: BaseUnit | null;
}

/** Sources list tags from general ("beverages") to specific ("orange juices"). */
const TAG_WEIGHTS = [1, 0.6];
const GENERAL_TAG_WEIGHT = 0.1;
const MIN_SCORE = 1;

/** Groups that probably hold equivalent products, best first. A person always confirms. */
export function suggestGroups(groups: Group[], product: Candidate): Group[] {
  const tags = product.tags.map(fold);
  const words = new Set([product.name, ...tags.slice(-TAG_WEIGHTS.length)].flatMap(toWords));
  return groups
    .filter((group) => !group.baseUnit || !product.baseUnit || group.baseUnit === product.baseUnit)
    .map((group) => {
      const groupTags = new Set(group.tags.map(fold));
      const tagScore = tags.reduce(
        (sum, tag, i) => sum + (groupTags.has(tag) ? (TAG_WEIGHTS[tags.length - 1 - i] ?? GENERAL_TAG_WEIGHT) : 0),
        0,
      );
      const nameWords = toWords(group.name);
      const nameMatches = nameWords.length > 0 && nameWords.every((word) => words.has(word));
      return { group, score: tagScore + (nameMatches ? 1.5 : 0) };
    })
    .filter((entry) => entry.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score || a.group.name.localeCompare(b.group.name))
    .map((entry) => entry.group);
}

export function newGroupName(product: Candidate): string {
  return capitalize(product.tags.at(-1) ?? product.name);
}

export function findGroup(groups: Group[], name: string): Group | undefined {
  return groups.find((group) => fold(group.name) === fold(name));
}

function toWords(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2)
    .map((word) => word.replace(/s$/, ''));
}
