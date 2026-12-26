/** `1 problem`, `2 problems`, `0.5 pts`: a count and its noun, singular only for exactly one. */
export const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;
