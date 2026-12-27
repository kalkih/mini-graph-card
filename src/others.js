/* eslint-disable import/prefer-default-export */

/**
 * The file contains functions which should be exposed for tests
 * and do not belong to other modules like "locale.js"
 */

import {
  log,
  getStringifiedValue,
} from './utils';
import { X, Y, ONE_HOUR } from './const';

const isString = value => typeof value === 'string' && value.trim() !== '';

const isNumber = value => typeof value === 'number' && Number.isFinite(value);

/**
  * Check if a value is a valid number
  * @param {any} value Value to be checked
  * @param {boolean} [allowString=false] Optional flag
  * to allow string representations of numbers (like "123")
  * @returns {boolean} True if value is a valid number, false otherwise
  */
const isNumeric = (value, allowString = false) => {
  if (isNumber(value)) {
    return true;
  }
  if (allowString && typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      // empty string
      return false;
    }
    // try to convert a string to a number
    const num = Number(trimmed);
    return Number.isFinite(num);
  }
  return false;
};

const NUMERIC_DOMAINS = ['counter', 'input_number', 'number'];

const isNumericEntity = (hass, entityId) => {
  if (!isString(entityId)) return false; // just in case
  const domain = entityId.split('.')[0];
  if (NUMERIC_DOMAINS.includes(domain)) return true;
  if (domain !== 'sensor') return false;
  if (hass === undefined || hass === null) return true; // assumption when hass is not ready
  if (typeof hass !== 'object') return false;
  const stateObj = hass.states && hass.states[entityId];
  if (!stateObj || !stateObj.attributes) return false;
  return isString(stateObj.attributes.unit_of_measurement)
    || isString(stateObj.attributes.state_class);
};

/**
 * Log a warning if a configuration numeric value is passed as a string.
 * @param {any} value Value to check
 * @param {string} option Name of the option for the log message
 */
const logStringWarning = (value, option) => {
  if (typeof value === 'string') {
    log(`Warning for option "${option}": [${value}] is configured as a string; please make it a number`);
  }
};

/**
  * Return a multiplying factor (exponential or scale) based on a "value_factor" option
  * @param {object | any} config Card config
  * @param {number} [index] Index of an entity in config.entities
  * (`undefined` stands for a primary Y-axis, `-1` - for a secondary Y-axis)
  * @returns {number} Multiplying factor
  */
const getFactor = (config, index = undefined) => {
  if (!config || typeof config !== 'object' /* safe guard for tests */) {
    // fallback to a default factor (safe guard just in case)
    return 1;
  }

  let value_factor;
  const validIndex = isNumber(index)
    && index >= 0
    && Array.isArray(config.entities)
    && config.entities[index] !== undefined;

  const selectValueFactor = (cfg, axis) => {
    let vf;
    let place;
    if (cfg.y_axis
      && cfg.y_axis[axis]
      && cfg.y_axis[axis].value_factor !== undefined
      && cfg.y_axis[axis].value_factor !== null) {
      vf = cfg.y_axis[axis].value_factor;
      place = axis;
    } else {
      // use global value_factor
      vf = cfg.value_factor;
      place = 'global';
    }
    return { vf, place };
  };


  let yAxis;
  // Note that per-entity value_factor options are not supported yet,
  // so a corresponding logic is temporarily disabled
  /* if (validIndex && config.entities[index].value_factor !== undefined) {
    // provided a per-entity value_factor
    ({ value_factor } = config.entities[index]);
  } else */ if ((validIndex && config.entities[index].y_axis === 'secondary')
   || index === -1) {
    // use value_factor for secondary Y-axis labels for entities
    // with 'y_axis: secondary' (y_axis='secondary'),
    // use value_factor for secondary Y-axis labels (index=-1),
    // or fallback to a global option;
    // if value_factor = undefined, then later it will fallback to 1
    ({ vf: value_factor, place: yAxis } = selectValueFactor(config, 'secondary'));
  } else {
    // use value_factor for primary Y-axis labels,
    // or fallback to a global option;
    // if value_factor = undefined, then later it will fallback to 1
    ({ vf: value_factor, place: yAxis } = selectValueFactor(config, 'primary'));
  }

  if (value_factor === undefined || value_factor === null) {
    // fallback to a default factor
    return 1;
  }

  const displayOption = yAxis
    ? yAxis !== 'global'
      ? `y_axis.${yAxis}.value_factor`
      : 'value_factor'
    : `entities[${index}].value_factor`; // temporarily not working

  const getExponent = factor => 10 ** factor;
  const logInvalidValueFactor = factor_obj => log(`invalid "${displayOption}": [${getStringifiedValue(factor_obj)}]`);

  if (typeof value_factor === 'object' && !Array.isArray(value_factor)) {
    const { type, factor } = value_factor;
    if (type === undefined || factor === undefined
      || type === null || factor === null // also covered by isString & isNumeric
      || !isString(type) || !isNumeric(factor, true)) {
      // invalid options, fallback to a default factor
      logInvalidValueFactor(value_factor);
      return 1;
    }
    if (type === 'exponent' || type === 'scale') {
      // log a warning in case of a string presentation of a number
      logStringWarning(factor, displayOption);
      switch (type) {
        case 'exponent':
          return getExponent(Number(factor));
        default: // scale
          return Number(factor);
      }
    }
    // invalid 'type' option, fallback to a default factor
    logInvalidValueFactor(value_factor);
    return 1;
  }

  if (isNumeric(value_factor, true)) {
    // log a warning in case of a string presentation of a number
    logStringWarning(value_factor, displayOption);
    // use a legacy "exponent" way
    return getExponent(Number(value_factor));
  }

  logInvalidValueFactor(value_factor);
  // fallback to a default factor
  return 1;
};

/**
 * Parse a bound value accounting for an optional "~" prefix.
 * @param {any} bound Bound with a possible "~" prefix
 * @returns {{value: number, soft: boolean}|undefined} Parsed value, or undefined
 */
const parseBound = (bound) => {
  if (typeof bound !== 'number' && typeof bound !== 'string') {
    return undefined;
  }

  const strBound = String(bound).trim();
  const isSoft = strBound.startsWith('~');
  const rawValue = isSoft
    ? strBound.slice(1)
    : strBound;

  if (isNumeric(rawValue, true)) {
    return {
      value: Number(rawValue) + 0, // "+ 0" added for tests
      soft: isSoft,
    };
  }

  return undefined;
};

/**
 * Calculate a bound
 * @param {'min'|'max'} type Type of bound
 * @param {Array<object>} series Array of Graph objects
 * @param {number|undefined} configVal User-defined boundary (clean number)
 * @param {boolean} isSoft True if the boundary is soft, false otherwise
 * @param {number} fallback Default boundary if series is empty
 * @returns {number} Calculated bound
 */
const getBound = (type, series, configVal, isSoft, fallback) => {
  if (type !== 'min' && type !== 'max') {
    const error = `The type "${type}" must be "min" or "max"`;
    log(error);
    throw new Error(error);
  }

  // Max/min values from a Graph object can be NaN - filter them out
  const validGraphValues = series
    .map(ele => ele[type])
    .filter(val => !Number.isNaN(val));

  if (configVal === undefined) {
    // dynamic boundary depending on values
    if (validGraphValues.length === 0) {
      // no valid coords in Graph - use a fallback
      return fallback;
    }
    // take a max/min value out of ["max/min value of each Graph object"]
    const computed = Math[type](...validGraphValues);
    return isNumeric(computed) // just in case
      ? computed
      : fallback;
  }

  if (!isSoft) {
    // fixed boundary - take a user defined boundary
    return configVal;
  }

  // soft boundary (respecting out of range values)
  if (validGraphValues.length === 0) {
    // no valid coords in Graph - take a user defined boundary
    return configVal;
  }
  // take a max/min value out of ["user-defined boundary", "max/min value of each Graph object"]
  return Math[type](configVal, ...validGraphValues);
};

/**
 * Recalculate boundaries accounting a 'minRange' value
 * @param {Array<number>} boundary Boundaries for recalculation
 * @param {number|undefined} lowerBound User-defined min boundary (clean number)
 * @param {number|undefined} upperBound User-defined max boundary (clean number)
 * @param {boolean} isSoftLowerBound "Soft" flag for user-defined min boundary
 * @param {boolean} isSoftUpperBound "Soft" flag for user-defined max boundary
 * @param {number|undefined} minRange Constraint to define a minimal range
 * @returns {Array<number>} Recalculated boundaries
 */
const getBoundsForMinRange = (
  boundary,
  lowerBound,
  upperBound,
  isSoftLowerBound,
  isSoftUpperBound,
  minRange,
) => {
  let newBoundary = [...boundary];
  if (!minRange) {
    return newBoundary;
  }

  const currentRange = Math.abs(boundary[0] - boundary[1]);
  const diff = parseFloat(minRange) - currentRange;

  if (diff > 0) {
    // if (minRange <= range), then boundaries are NOT recalculated
    const weights = [
      lowerBound !== undefined && !isSoftLowerBound
        ? 0
        : 1,
      upperBound !== undefined && !isSoftUpperBound
        ? 0
        : 1,
    ];
    const sum = weights[0] + weights[1];
    if (sum > 0) {
      newBoundary = [
        boundary[0] - diff * weights[0] / sum,
        boundary[1] + diff * weights[1] / sum,
      ];
    } else {
      // increase a range symmetrically
      newBoundary = [
        boundary[0] - diff / 2,
        boundary[1] + diff / 2,
      ];
    }
  }

  return newBoundary;
};

/**
 * Calculate bounds for a particular Y-axis
 * @param {Array<object>} series Array of Graph objects
 * associated with a particular Y-axis
 * @param {number|undefined} lowerBound User-defined min bound (clean number)
 * @param {number|undefined} upperBound User-defined max bound (clean number)
 * @param {boolean} isSoftLowerBound "Soft" flag for user-defined min bound
 * @param {boolean} isSoftUpperBound "Soft" flag for user-defined max bound
 * @param {Array<number>} fallback Default bounds if series is empty
 * @param {number|undefined} minRange Constraint to define a minimal range
 * @returns {Array<number>} Calculated bounds
 */
const getBounds = (
  series,
  lowerBound,
  upperBound,
  isSoftLowerBound,
  isSoftUpperBound,
  fallback,
  minRange,
) => {
  // calculate max/min bounds
  let [lower, upper] = [
    getBound('min', series, lowerBound, isSoftLowerBound, fallback[0]),
    getBound('max', series, upperBound, isSoftUpperBound, fallback[1]),
  ];

  // prevent "upper < lower" case:
  // may only happen when user defined either lower_bound or upper_bound
  if (lower > upper) {
    if (lowerBound !== undefined) {
      upper = lower;
    } else if (upperBound !== undefined) {
      lower = upper;
    }
  }
  let boundary = [lower, upper];

  // re-calculate bounds using a defined constraint
  if (minRange) {
    boundary = getBoundsForMinRange(
      boundary,
      lowerBound,
      upperBound,
      isSoftLowerBound,
      isSoftUpperBound,
      minRange,
    );
  }

  return boundary;
};

/**
 * Applies zero_position constraint to boundaries [lower, upper]
 * @param {Array<number>} boundary Current [lower, upper] boundaries
 * @param {number} zeroPos zero_position config value (0..1)
 * @param {boolean} invert True if the Y-axis is inverted, false otherwise
 * @returns {Array<number>} New boundaries
 */
const getBoundsForCustomZeroPosition = (boundary, zeroPos, invert) => {
  if (zeroPos === undefined || zeroPos === null) {
    return boundary;
  }

  let l1 = boundary[0];
  const u1 = boundary[1];

  // prevent division by 0
  const safeZeroPos = Math.max(0.0001, Math.min(0.9999, zeroPos));

  const topWeight = invert
    ? (1 - safeZeroPos)
    : safeZeroPos;
  const bottomWeight = invert
    ? safeZeroPos
    : (1 - safeZeroPos);

  if (u1 === l1) {
    l1 = u1 - Number.EPSILON;
  }

  let l2;
  let u2;

  const prioritizedUpper = (u1 >= 0 && l1 >= 0)
    || ((u1 > 0 && l1 < 0)
      && (Math.abs(u1) >= Math.abs(l1))
    );

  if (prioritizedUpper) {
    u2 = u1;
    l2 = -u2 * bottomWeight / topWeight;
    if (l1 < 0 && Math.abs(l2) < Math.abs(l1)) {
      l2 = l1;
      u2 = -l2 * topWeight / bottomWeight;
    }
  } else {
    l2 = l1;
    u2 = -l2 * topWeight / bottomWeight;
    if (u1 > 0 && Math.abs(u2) < Math.abs(u1)) {
      u2 = u1;
      l2 = -u2 * bottomWeight / topWeight;
    }
  }

  return [l2 + 0, u2 + 0]; // prevent "-0"
};

/**
 * Checks if an entry represents a "static value".
 * @param {Array<object> | any} entities Config "entities" array
 * @returns {Array<boolean>} Array of flags: true if "static value", false otherwise
 */
const getIsStaticValue = (entities) => {
  if (!Array.isArray(entities) || !entities.length) {
    return [];
  }
  return entities.map(
    entityConfig => Boolean(entityConfig && isNumeric(entityConfig.static_value)),
  );
};

/**
 * Checks if animation is enabled for a specific entry in config.entities.
 * @param {object} config Config object
 * @param {number} index Index of an entry in config.entities
 * @returns {boolean} True if animated, false otherwise
 */
const isEntryAnimated = (config, index) => {
  const entryConf = config.entities && config.entities[index];
  if (entryConf && entryConf.animate !== undefined && entryConf.animate !== null) {
    // note that invalid "animate" value is NOT ignored
    return entryConf.animate === true;
  }
  return config.animate === true;
};

const getDaysUntilNextMonday = day => (day === 0 ? 1 : 8 - day);

const CALENDAR_GROUP_BYS = ['week', 'date', '12h'];
const MILLISECONDS_IN_DAY = ONE_HOUR * 24;

/**
 * Check if a grouping type is aligned to local calendar boundaries
 * @param {string} groupBy Type of grouping
 * @returns {boolean} True if calendar-based grouping is used, false otherwise
 */
const isCalendarGroupBy = groupBy => CALENDAR_GROUP_BYS.includes(groupBy);

/**
 * Get a local calendar day number (independent of DST shifts)
 * @param {Date} date Date object
 * @returns {number} Number of local calendar days since 1970-01-01
 */
const getLocalDayNumber = date => Date.UTC(
  date.getFullYear(),
  date.getMonth(),
  date.getDate(),
) / MILLISECONDS_IN_DAY;

/**
 * Get an index of a local calendar slot for a grouping type
 * @param {Date} date Date object
 * @param {string} groupBy Type of grouping
 * @returns {number|undefined} Calendar slot index or undefined for non-calendar grouping
 */
const getCalendarSlot = (date, groupBy) => {
  const dayNumber = getLocalDayNumber(date);
  switch (groupBy) {
    case 'week':
      return Math.floor((dayNumber - ((date.getDay() + 6) % 7)) / 7);
    case 'date':
      return dayNumber;
    case '12h':
      return dayNumber * 2 + (date.getHours() < 12 ? 0 : 1);
    default:
      return undefined;
  }
};

/**
 * Shift a date by a number of grouping intervals using calendar arithmetic
 * for calendar-based grouping types
 * @param {Date} date Initial date
 * @param {string} groupBy Type of grouping
 * @param {number} steps Number of intervals to shift (positive - forward, negative - backward)
 * @returns {Date} Shifted date
 */
const shiftIntervalDate = (date, groupBy, steps) => {
  const result = new Date(date);
  switch (groupBy) {
    case 'week':
      result.setDate(result.getDate() + steps * 7);
      break;
    case 'date':
      result.setDate(result.getDate() + steps);
      break;
    case '12h':
      result.setHours(result.getHours() + steps * 12);
      break;
    default:
      break;
  }
  return result;
};

/**
 * Get start & end dates of a grouped interval bucket
 * @param {Date} endBoundary End boundary of the most recent bucket
 * @param {string} groupBy Type of grouping
 * @param {number} count Number of intervals from the end boundary to the bucket
 * @returns {{start: Date, end: Date}} Bucket start & end dates (end is shifted by one minute)
 */
const getGroupBucketDates = (endBoundary, groupBy, count) => {
  const end = shiftIntervalDate(endBoundary, groupBy, -count);
  end.setMilliseconds(end.getMilliseconds() - 60000);
  const start = shiftIntervalDate(endBoundary, groupBy, -(count + 1));
  return { start, end };
};

/**
 * Get start & end dates of an elapsed-time interval bucket
 * @param {Date} endBoundary End boundary of the most recent bucket
 * @param {number} interval Interval duration in milliseconds
 * @param {number} count Number of intervals from the end boundary to the bucket
 * @param {number} oneMinute One minute offset in ms (0 for ungrouped intervals)
 * @returns {{start: Date, end: Date}} Bucket start & end dates
 */
const getElapsedBucketDates = (endBoundary, interval, count, oneMinute) => {
  const endTime = endBoundary.getTime();
  const end = new Date(endTime - oneMinute - (interval * count));
  const start = new Date(endTime - (interval * (count + 1)));
  return { start, end };
};

/**
 * Get an index of a time bucket for a history point
 * @param {number} timestamp History point timestamp in ms
 * @param {number} endTimestamp End boundary of the most recent bucket in ms
 * @param {string} groupBy Type of grouping
 * @param {number} hoursToShow Number of hours to show
 * @param {number} pointsPerHour Number of buckets per hour
 * @returns {number} Bucket index (negative if the point is before the timespan)
 */
const getGroupBucketIndex = (
  timestamp,
  endTimestamp,
  groupBy,
  hoursToShow,
  pointsPerHour,
) => {
  const nIntervals = Math.ceil(hoursToShow * pointsPerHour);
  const maxKey = nIntervals - 1;
  let key;
  if (isCalendarGroupBy(groupBy)) {
    const itemSlot = getCalendarSlot(new Date(timestamp), groupBy);
    const endSlot = getCalendarSlot(new Date(endTimestamp), groupBy);
    key = nIntervals - (endSlot - itemSlot);
  } else {
    const age = endTimestamp - timestamp;
    const ageIntervals = (age * pointsPerHour) / ONE_HOUR;
    key = maxKey - Math.ceil(ageIntervals) + 1;
  }
  return Math.min(maxKey, key);
};

/**
 * Get a datetime of the interval's end
 * @param {string} groupBy Type of grouping
 * @param {Date} date Current datetime
 * @returns {Date} Datetime of the interval's end
 */
const getIntervalEndDate = (date, groupBy) => {
  switch (groupBy) {
    // case 'month': // Not supported yet officially
    //   date.setMonth(date.getMonth() + 1);
    //   date.setDate(1);
    //   date.setHours(0, 0, 0, 0);
    //   break;
    case 'week':
      date.setDate(date.getDate() + getDaysUntilNextMonday(date.getDay()));
      date.setHours(0, 0, 0, 0);
      break;
    case 'date':
      date.setDate(date.getDate() + 1);
      date.setHours(0, 0, 0, 0);
      break;
    case '12h': {
      if (date.getHours() < 12) {
        date.setHours(12, 0, 0, 0);
      } else {
        date.setDate(date.getDate() + 1);
        date.setHours(0, 0, 0, 0);
      }
      break;
    }
    case 'hour':
      date.setHours(date.getHours() + 1, 0, 0, 0);
      break;
    case '30min': {
      const minutes = date.getMinutes();
      const newMinutes = Math.ceil((minutes + 1) / 30) * 30;
      date.setMinutes(newMinutes, 0, 0);
      break;
    }
    case '15min': {
      const minutes = date.getMinutes();
      const newMinutes = Math.ceil((minutes + 1) / 15) * 15;
      date.setMinutes(newMinutes, 0, 0);
      break;
    }
    default:
      break;
  }
  return date;
};

/**
 * Check if 'show.state' option enables an 'overall' calculation
 * @param {string | any} stateOption config.show.state option value
 * @returns {boolean} True if overall calculation is requested, false otherwise
 */
const isOverallState = (stateOption) => {
  if (typeof stateOption !== 'string') return false;
  return stateOption === 'overall'
    || (stateOption.startsWith('overall_') && stateOption.length > 8);
};

/**
 * Parse the 'show.state' option to determine a method for 'overall' calculation
 * @param {string | any} stateOption config.show.state option value
 * @returns {string|undefined} Aggregate function name
 */
const parseOverallFuncName = (stateOption) => {
  if (!isOverallState(stateOption) || stateOption === 'overall') {
    return undefined;
  }
  return stateOption.substring(8);
};

/**
* Return an object attribute value
* @returns {any} Value of an attribute/subattribute
* @param {any} obj stateObj.attributes
* @param {string | any} path Attribute defined as either a singular attribute or a tree-like path
*/
const getObjectAttr = (obj, path) => {
  if (!obj || typeof obj !== 'object' /* invalid object */
    || typeof path !== 'string' || !path /* invalid path */) {
    return undefined;
  }
  return path.split('.').reduce(
    (res, key) => (res && typeof res === 'object' // dict or array
      ? res[key]
      : undefined),
    obj,
  );
};

/**
* Check if an attribute path represents a nested object path (contains a dot separator)
* @returns {boolean} True if a path contains a dot separator, false otherwise
* @param {string | any} path Attribute defined as either a singular attribute or a tree-like path
*/
const isObjectAttr = path => (typeof path === 'string' && path.includes('.'));

/**
* Convert a raw historic value using a state_map option.
* Strict mapping converts a raw value into an index.
* Relaxed mapping keeps original data untouched
* @param {object} res Record from a history
* @param {object} stateMapConfig state_map config object
* @returns {void}
*/
const convertStateByMap = (res, stateMapConfig) => {
  const stateMapArray = stateMapConfig.map;
  const keepValues = stateMapConfig.keep_values;
  if (stateMapArray.length === 0 || keepValues === true) {
    // the "stateMapArray.length === 0" check is only needed for tests
    return;
  }
  const stringState = String(res.state);
  const resultIndex = stateMapArray.findIndex(s => String(s.value) === stringState);
  if (resultIndex !== -1) {
    res.state = resultIndex;
  } else {
    res.state = NaN;
  }
};

/**
 * Calculate tangent at some point
 * (Monotone Piecewise Cubic Interpolation of Fritsch–Butland)
 * @param {Array<number>} pA Previous point [X, Y, Value]
 * @param {Array<number>} pB Target point [X, Y, Value]
 * @param {Array<number>} pC Next point [X, Y, Value]
 * @returns {number} Tangent dy/dx at point B
 */
const getMonotoneTangent = (pA, pB, pC) => {
  // note: only X & Y components are used from pA, pB, pC
  const dx1 = pB[X] - pA[X];
  const dx2 = pC[X] - pB[X];
  const d1 = dx1 > 0 // prevent division by 0
    ? (pB[Y] - pA[Y]) / dx1 // tangent
    : 0;
  const d2 = dx2 > 0 // prevent division by 0
    ? (pC[Y] - pB[Y]) / dx2 // tangent
    : 0;

  // if local peak (different signs), flatline (some tangent = 0)
  // or boundary (prev or next point is same as target point)
  if (d1 * d2 <= 0) {
    return 0; // zero tangent
  }

  // harmonic tangent
  const w1 = 2 * dx2 + dx1;
  const w2 = dx2 + 2 * dx1;
  return (w1 + w2) / (w1 / d1 + w2 / d2);
};

/**
 * Calculate a midpoint
 * @param {number} Ax X coord for point 1
 * @param {number} Ay Y coord for point 1
 * @param {number} Bx X coord for point 2
 * @param {number} By Y coord for point 2
 * @returns {[number,number]} Coords of midpoint
 */
const getMidPoint = (Ax, Ay, Bx, By) => {
  const Zx = (Ax + Bx) / 2;
  const Zy = (Ay + By) / 2;
  return [Zx, Zy];
};

export {
  isString,
  isNumber,
  isNumeric,
  isNumericEntity,
  logStringWarning,
  getFactor,
  parseBound,
  getBound,
  getBounds,
  getBoundsForCustomZeroPosition,
  getBoundsForMinRange, // for tests only
  getIsStaticValue,
  isEntryAnimated,
  getIntervalEndDate,
  getGroupBucketIndex,
  getGroupBucketDates,
  getElapsedBucketDates,
  isCalendarGroupBy,
  parseOverallFuncName,
  isOverallState,
  getObjectAttr,
  isObjectAttr,
  convertStateByMap,
  getMonotoneTangent, getMidPoint,
};
