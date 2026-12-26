import { log } from './utils';

/**
 * Starting from the given index, increment the index until an array element
 * with a "value" property is found
 * @param {Array} stops Array of threshold stops
 * @param {number} startIndex Index to start searching from
 * @returns {number} Index of the first stop with a defined "value", or -1 if not found
 */
const findFirstValuedIndex = (stops, startIndex) => {
  for (let i = startIndex; i < stops.length; i += 1) {
    if (stops[i] && stops[i].value != null) { // not null & undefined
      return i;
    }
  }
  const error = 'Error in threshold interpolation: could not find right-nearest valued stop. '
    + 'Do the first and last thresholds have a set "value"?';
  log(error);
  return -1;
};

/**
 * Interpolates the "value" of each stop.
 * Each stop can be a color string or an object of type
 * (but the first & last stops must contain a "value").
 * ```
 * {
 *   color: string
 *   value?: number | null
 * }
 * ```
 * And the values will be interpolated by the nearest valued stops.
 *
 * For example, given values `[ 0, null, null, 4, null, 3]`,
 * the interpolation will output `[ 0, 1.3333, 2.6667, 4, 3.5, 3 ]`
 *
 * Note that values will be interpolated ascending and descending.
 * All that's necessary is that the first and the last elements have values.
 *
 * @param {Array<object|string|any>} stops Array of threshold stops
 * @returns {Array<{ color: string, value: number }>|any} Interpolated stops,
 * or original "stops" value if invalid/empty
 */
const interpolateStops = (stops) => {
  if (!stops || !Array.isArray(stops) || !stops.length) {
    return stops;
  }
  if (!stops[0] || stops[0].value == null
    || !stops[stops.length - 1] || stops[stops.length - 1].value == null) { // null or undefined
    const error = 'The first and last thresholds must have a set "value"';
    log(error);
    return [];
  }

  let leftValuedIndex = 0;
  let rightValuedIndex = null;

  return stops.map((stop, stopIndex) => {
    if (!stop) return null;
    if (stop.value != null) { // not null & undefined
      leftValuedIndex = stopIndex;
      return { ...stop };
    }

    if (rightValuedIndex == null || stopIndex > rightValuedIndex) {
      rightValuedIndex = findFirstValuedIndex(stops, stopIndex);
      if (rightValuedIndex === -1) {
        // impossible case since first & last entries are already checked
        return null;
      }
    }

    // y = mx + b
    // m = dY/dX
    // x = index in question
    // b = left value

    const leftValue = stops[leftValuedIndex].value;
    const rightValue = stops[rightValuedIndex].value;
    const m = (rightValue - leftValue) / (rightValuedIndex - leftValuedIndex);
    return {
      color: typeof stop === 'string' ? stop : stop.color,
      value: m * (stopIndex - leftValuedIndex) + leftValue,
    };
  }).filter(entry => entry !== null);
};

/**
 * Process color_thresholds array: first interpolate it (if needed),
 * then either return it "as is" (if type = smooth)
 * or augment it with additional stops to prevent an unneeded color transition (if type = hard)
 * @param {Array<{ color: string, value?: number }>} stops Initial color_thresholds array
 * @param {string} type Type of color thresholds transition
 * @returns {Array<{ color: string, value: number }>} Processed color_thresholds array
 */
const computeThresholds = (stops, type) => {
  if (!Array.isArray(stops) || !stops.length) {
    return [];
  }
  const valuedStops = interpolateStops(stops);
  if (!valuedStops.length) {
    return [];
  }
  valuedStops.sort((a, b) => b.value - a.value);

  if (type === 'smooth') {
    return valuedStops;
  }

  const rect = [].concat(...valuedStops.map((stop, i) => {
    const nextStop = valuedStops[i + 1];
    const delta = nextStop
      ? Math.abs(stop.value - nextStop.value) * 0.0001
      : Math.abs(stop.value) * 0.0001 || 0.0001;
    return [
      stop,
      {
        value: stop.value - delta,
        color: nextStop ? nextStop.color : stop.color,
      },
    ];
  }));
  return rect;
};

export {
  findFirstValuedIndex, // tests only
  interpolateStops, // tests only
  computeThresholds,
};
