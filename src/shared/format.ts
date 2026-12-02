import type { StatInfo } from './catalog';

const NUMBER = new Intl.NumberFormat('en-US');

/** 4918 -> "4,918" */
export function formatNumber(value: number): string {
  return NUMBER.format(value);
}

/** "1 yard", "45 yards" */
export function formatUnits(value: number, stat: Pick<StatInfo, 'unit' | 'unitOne'>): string {
  return `${formatNumber(value)} ${value === 1 ? stat.unitOne : stat.unit}`;
}
