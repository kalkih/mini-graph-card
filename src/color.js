import { interpolateRgb } from 'd3-interpolate';
import { isString } from './others';

const isAssumingCssVar = (value) => {
  if (!isString(value)) {
    return false;
  }
  const trimmed = value.trim();
  return trimmed.startsWith('var(--')
    && trimmed.endsWith(')')
    && trimmed.length > 7;
};

const convertCssVarToValue = (cssVar) => {
  const name = cssVar.trim().replace('var(', '').replace(')', '');
  let element = document.querySelector('ha-card'); // eslint-disable-line no-undef
  if (!element)
    element = document.body; // eslint-disable-line no-undef
  return window
    ? window.getComputedStyle(element).getPropertyValue(name)
    : '#000000';
};

const interpolateRGB = (start, end, y) => {
  const _start = isAssumingCssVar(start)
    ? convertCssVarToValue(start)
    : start;
  const _end = isAssumingCssVar(end)
    ? convertCssVarToValue(end)
    : end;
  return interpolateRgb(_start, _end)(y);
};

export {
  interpolateRGB,
  isAssumingCssVar, // tests only
};
