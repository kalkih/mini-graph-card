import type { BoundsType } from '../types/boundsType';

export const GRAPH_SETTINGS = {
  margin: [5, 5] as [number, number],
  width: 300, // 290 + 5*2 (resulting graph._width = 290)
  height: 120, // 100 + 5*4 (resulting graph._height = 100)
};

interface GraphMockType extends BoundsType {
  overall?: number;
}

export const GRAPH_OBJECTS_VALID: GraphMockType[] = [
  { min: 50, max: 150 },
  { min: 0, max: 100 },
  { min: -100, max: 50 },
  { min: -200, max: 0 },
  { min: -300, max: -100 },
];

export const GRAPH_OBJECTS_NAN: GraphMockType[] = [
  { min: NaN, max: NaN },
  { min: NaN, max: NaN },
  { min: NaN, max: NaN },
];

export const GRAPH_OBJECTS = [ ...GRAPH_OBJECTS_VALID, ...GRAPH_OBJECTS_NAN ];

export const getSmoothing = (index: number): boolean|'cubic'|'quadratic' => {
  return ([false, true, 'cubic', 'quadratic'] as const)[index];
};
