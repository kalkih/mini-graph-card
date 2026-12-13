import { DEFAULT_STATIC_VALUE_LABEL_OFFSET_X } from './const';
import {
  log,
  getStringifiedValue,
} from './utils';
import {
  isString,
  isNumber,
  isNumeric,
  logStringWarning,
  getBound,
  isEntryAnimated,
} from './others';

const invOptMsgPreamble = optName => `Invalid option "${optName}"`;

/**
 * Compose a message.
 * @param {string} optName Detailed option name
 * @param {any} value Value to be logged
 * @param {any} fallback Fallback value
 * @param {object} [params={}] Optional parameters
 * @param {string} [params.action='adjusting'] Optional action name
 * @param {string} [params.details] Optional details
 * @returns {void}
 */
const logInvalidValue = (
  optName,
  value,
  fallback,
  params = {},
) => {
  const {
    action = 'adjusting',
    details = undefined,
  } = params;
  log(`${invOptMsgPreamble(optName)}:`
    + ` [${getStringifiedValue(value)}]`
    + `${details ? ` (${details})` : ''};`
    + ` ${action} value to [${fallback}]`);
};

/* eslint-disable no-param-reassign */
/**
 * Check if entities are properly defined.
 * @param {Array} configEntities Config 'entities' object
 * @returns {void}
 */
const checkEntities = (configEntities) => {
  if (!Array.isArray(configEntities)) {
    const error = 'Please provide the "entities" option as a list';
    log(error);
    throw new Error(error);
  }

  configEntities.forEach((entityConfig, index) => {
    const isShorthandString = isString(entityConfig);
    const hasEntity = Boolean(entityConfig
      && isString(entityConfig.entity));
    const hasStaticValue = Boolean(entityConfig
      && isNumeric(entityConfig.static_value, true));
    if (!isShorthandString && !hasEntity && !hasStaticValue) {
      const error = `Invalid configuration at index ${index}: Either "entity" or "static_value" must be specified`;
      log(error);
      throw new Error(error);
    }
    if (isShorthandString) {
      configEntities[index] = { entity: entityConfig };
    }
    if (hasStaticValue) {
      logStringWarning(entityConfig.static_value, `entities[${index}].static_value`);
      entityConfig.static_value = Number(entityConfig.static_value);
    }
  });
};
/* eslint-enable no-param-reassign */

/**
 * Check if an option is numeric (if not undefined);
 * fallback to a default value if not numeric or out of bounds.
 * @param {object} config Config object
 * @param {string} option Name of option to be checked
 * @param {number|undefined} defaultValue Default fallback value
 * @param {object} [params={}] Optional parameters
 * @param {number} [params.minBound] Optional minimum allowed value
 * @param {number} [params.maxBound] Optional maximum allowed value
 * @param {boolean} [params.allowString=false] Optional flag
 * to allow string representations of numbers
 * @param {string} [params.logOptionName] Optional custom option name for detailed log output
 * @param {boolean} [params.allowUndefined=true] Optional flag
 * to treat 'undefined' as valid and return undefined
 * @param {boolean} [params.silentUndefined=false] Optional flag
 * to suppress logging when falling back from 'undefined' (if allowUndefined is false)
 * @returns {number|undefined} Cleared value, or undefined
 */
const checkNumericOption = (
  config,
  option,
  defaultValue,
  params = {},
) => {
  const {
    minBound = undefined,
    maxBound = undefined,
    allowString = false,
    allowUndefined = true,
    silentUndefined = false,
    logOptionName = undefined,
  } = params;
  const displayOption = logOptionName || option;
  const value = config[option];

  if (value === undefined) {
    if (allowUndefined) {
      return undefined;
    }
    if (!silentUndefined) {
      logInvalidValue(
        displayOption,
        value,
        defaultValue,
      );
    }
    return defaultValue;
  }

  const isNum = isNumeric(value, allowString);
  if (isNum) {
    const valueNumeric = Number(value);
    const isMinValid = minBound === undefined || valueNumeric >= minBound;
    const isMaxValid = maxBound === undefined || valueNumeric <= maxBound;
    if (isMinValid && isMaxValid) {
      // log a warning in case of a string presentation of a number
      logStringWarning(value, displayOption);
      return valueNumeric; // return type 'number'
    }
  }

  const clearedValue = defaultValue;
  let errorDescr = value !== null
    ? 'not a numeric value'
    : undefined;
  if (isNum) {
    const valueNumeric = Number(value);
    if (minBound !== undefined && valueNumeric < minBound) {
      errorDescr = `out of bounds, minimum allowed: ${minBound}`;
    } else if (maxBound !== undefined && valueNumeric > maxBound) {
      errorDescr = `out of bounds, maximum allowed: ${maxBound}`;
    }
  }
  logInvalidValue(
    displayOption,
    value,
    clearedValue,
    { details: errorDescr },
  );
  return clearedValue;
};

/**
 * Check if an option is integer;
 * fallback to a default value if not numeric or out of bounds;
 * round to an integer if needed.
 * @param {object} config Config object
 * @param {string} option Name of option to be checked
 * @param {number|undefined} defaultValue Default fallback value (must be integer)
 * @param {object} [params={}] Optional parameters
 * @param {number} [params.minBound] Optional minimum allowed value
 * @param {number} [params.maxBound] Optional maximum allowed value
 * @param {boolean} [params.allowString=false] Optional flag
 * to allow string representations of numbers
 * @param {string} [params.logOptionName] Optional custom option name for detailed log output
 * @param {boolean} [params.allowUndefined=true] Optional flag
 * to treat 'undefined' as valid and return undefined
 * @param {boolean} [params.silentUndefined=false] Optional flag
 * to suppress logging when falling back from 'undefined' (if allowUndefined is false)
 * @returns {number|undefined} Cleared value, or undefined
 */
const checkIntegerOption = (
  config,
  option,
  defaultValue,
  params = {},
) => {
  const value = checkNumericOption(config, option, defaultValue, params);
  if (value !== undefined && !Number.isInteger(value)) {
    const roundedValue = Math.round(value) + 0; // prevent "-0" value
    const displayOption = params.logOptionName || option;
    logInvalidValue(
      displayOption,
      value,
      roundedValue,
      { action: 'rounding' },
    );
    return roundedValue;
  }
  return value;
};

/**
 * Check option which is a "boolean"
 * @param {object} config Config object
 * @param {string} option Name of option to be checked
 * @param {boolean|undefined} defaultValue Default fallback value
 * @param {object} [params={}] Optional parameters
 * @param {boolean} [params.allowString=false] Optional flag
 * to allow string representations of boolean
 * @param {string} [params.logOptionName] Optional custom option name for detailed log output
 * @param {boolean} [params.allowUndefined=true] Optional flag
 * to treat 'undefined' as valid and return undefined
 * @param {boolean} [params.silentUndefined=false] Optional flag
 * to suppress logging when falling back from 'undefined' (if allowUndefined is false)
 * @returns {boolean|undefined} Cleared value, or undefined
 */
const checkBoolOption = (
  config,
  option,
  defaultValue,
  params = {},
) => {
  const {
    allowString = false,
    allowUndefined = true,
    silentUndefined = false,
    logOptionName = undefined,
  } = params;
  const displayOption = logOptionName || option;
  const value = config[option];

  if (value === undefined) {
    if (allowUndefined) {
      return undefined;
    }
    if (!silentUndefined) {
      logInvalidValue(
        displayOption,
        value,
        defaultValue,
      );
    }
    return defaultValue;
  }

  const isBool = typeof value === 'boolean';
  const isStr = allowString && typeof value === 'string';

  if (value === null
    || !(isBool || isStr)) {
    logInvalidValue(
      displayOption,
      value,
      defaultValue,
      { details: (typeof value) },
    );
    return defaultValue;
  }

  if (isBool) {
    return value;
  }

  const converted = value.trim().toLowerCase();
  const possibleSubstitutes = allowString
    ? ['false', 'true']
    : [];
  if (!possibleSubstitutes.includes(converted)) {
    logInvalidValue(
      displayOption,
      value,
      defaultValue,
      { details: (typeof value) },
    );
    return defaultValue;
  }
  return converted === 'true';
};

/**
 * Check option which is a "string" for permitted values
 * @param {object} config Config object
 * @param {string} option Name of option to be checked
 * @param {Array<string>} permittedValues Permitted values
 * @param {string|undefined} defaultValue Default fallback value
 * @param {object} [params={}] Optional parameters
 * @param {string} [params.logOptionName] Optional custom option name for detailed log output
 * @param {boolean} [params.allowUndefined=true] Optional flag
 * to treat 'undefined' as valid and return undefined
 * @param {boolean} [params.silentUndefined=false] Optional flag
 * to suppress logging when falling back from 'undefined' (if allowUndefined is false)
 * @returns {string|undefined} Cleared value, or undefined
 */
const checkStringOption = (
  config,
  option,
  permittedValues,
  defaultValue,
  params = {},
) => {
  const {
    allowUndefined = true,
    silentUndefined = false,
    logOptionName = undefined,
  } = params;
  const displayOption = logOptionName || option;
  const value = config[option];

  if (value === undefined) {
    if (allowUndefined) {
      return undefined;
    }
    if (!silentUndefined) {
      logInvalidValue(
        displayOption,
        value,
        defaultValue,
      );
    }
    return defaultValue;
  }

  const isStr = isString(value);
  if (value === null
    || !isStr
  ) {
    logInvalidValue(
      displayOption,
      value,
      defaultValue,
      { details: (typeof value) },
    );
    return defaultValue;
  }

  if (!permittedValues.includes(value)) {
    logInvalidValue(
      displayOption,
      value,
      defaultValue,
      { details: (typeof value) },
    );
    return defaultValue;
  }
  return value;
};

/**
 * Check option which is a "boolean" or "string" for permitted values
 * @param {object} config Config object
 * @param {string} option Name of option to be checked
 * @param {Array<string>} permittedValues Permitted values
 * @param {boolean|string|undefined} defaultValue Default fallback value
 * @param {object} [params={}] Optional parameters
 * @param {boolean} [params.allowString=false] Optional flag
 * to allow string representations of boolean
 * @param {string} [params.logOptionName] Optional custom option name for detailed log output
 * @param {boolean} [params.allowUndefined=true] Optional flag
 * to treat 'undefined' as valid and return undefined
 * @param {boolean} [params.silentUndefined=false] Optional flag
 * to suppress logging when falling back from 'undefined' (if allowUndefined is false)
 * @returns {boolean|string|undefined} Cleared value, or undefined
 */
const checkBoolStringOption = (
  config,
  option,
  permittedValues,
  defaultValue,
  params = {},
) => {
  const {
    allowString = false,
    allowUndefined = true,
    silentUndefined = false,
    logOptionName = undefined,
  } = params;
  const displayOption = logOptionName || option;
  const value = config[option];

  if (value === undefined) {
    if (allowUndefined) {
      return undefined;
    }
    if (!silentUndefined) {
      logInvalidValue(
        displayOption,
        value,
        defaultValue,
      );
    }
    return defaultValue;
  }

  const isBoolLike = typeof value === 'boolean'
    || (allowString && typeof value === 'string'
      && ['false', 'true'].includes(value.toLowerCase()));
  if (isBoolLike) {
    return checkBoolOption(
      config,
      option,
      defaultValue,
      params,
    );
  }

  return checkStringOption(
    config,
    option,
    permittedValues,
    defaultValue,
    params,
  );
};

/* eslint-disable no-param-reassign */
/**
 * Check values of options for static_value.
 * @param {object} config Config object
 * @returns {void}
 */
const checkStaticConfig = (config) => {
  const validateStatic = (conf, defaultValue, prefix = '') => {
    if (conf.static === undefined) {
      return;
    }

    if (conf.static === null || typeof conf.static !== 'object' || Array.isArray(conf.static)) {
      // invalid "static" object
      logInvalidValue(
        `${prefix}static`,
        conf.static,
        undefined,
        { details: (typeof conf.static), action: 'unsetting' },
      );
      conf.static = undefined;
      return;
    }

    conf.static.label_offset_x = checkNumericOption(
      conf.static,
      'label_offset_x',
      defaultValue,
      {
        minBound: 0,
        maxBound: 100,
        allowString: true,
        logOptionName: `${prefix}static.label_offset_x`,
      },
    );
  };

  validateStatic(config, DEFAULT_STATIC_VALUE_LABEL_OFFSET_X);
  config.entities.forEach(
    (entityConfig, index) => validateStatic(entityConfig, undefined, `entities[${index}].`),
  );
};
/* eslint-enable no-param-reassign */

/**
 * Check if a bound option is valid (accounting for an optional "~" prefix).
 * @param {object} config Config object
 * @param {string} option Name of the option to be checked
 * @param {string} logOptionName Option name for detailed log output
 * @returns {{ value: number, soft: boolean }|undefined} Cleared parsed value, or undefined
  */
const checkBoundOption = (config, option, logOptionName) => {
  const value = config[option];

  if (value === undefined || value === null) {
    return undefined;
  }

  // getBound() can handle wrong data types
  const parsed = getBound(value);
  if (parsed !== undefined) {
    // getBound() returns a valid numeric bound with a boolean 'soft' flag
    if (!parsed.soft && typeof value === 'string') {
      // check for a "string number"
      // log a warning in case of a string presentation of a number
      logStringWarning(value, logOptionName);
    }
    return parsed;
  }

  // invalid type or value of the option
  logInvalidValue(
    logOptionName,
    value,
    undefined,
    { details: 'not a numeric value', action: 'unsetting' },
  );
  return undefined;
};

/**
 * Check both upper/lower bounds for valid values.
 * @param {object} config Config object
 * @param {string} yAxis Y-axis type (primary/secondary)
 * @returns {{
 *   lowerBound: string|number|undefined,
 *   upperBound: string|number|undefined,
 *   lowerBoundParsed: { value: number, soft: boolean }|undefined,
 *   upperBoundParsed: { value: number, soft: boolean }|undefined,
 * }} Cleared bounds & their parsed components
 */
const checkBounds = (config, yAxis) => {
  const lowerBoundParsed = checkBoundOption(
    config,
    'lower_bound',
    `${yAxis}.lower_bound`,
  );
  let upperBoundParsed = checkBoundOption(
    config,
    'upper_bound',
    `${yAxis}.upper_bound`,
  );

  // merge value & soft into a proper string
  const formatBound = bound => (bound.soft ? `~${bound.value}` : bound.value);

  if (lowerBoundParsed !== undefined && upperBoundParsed !== undefined) {
    const cleanLowerBound = lowerBoundParsed.value;
    const cleanUpperBound = upperBoundParsed.value;
    if (cleanUpperBound <= cleanLowerBound) {
      log(`Invalid ${yAxis} lower & upper bounds:`
        + ` [${formatBound(lowerBoundParsed)}, ${formatBound(upperBoundParsed)}];`
        + ` unsetting value of "${yAxis}.upper_bound" to undefined`);
      upperBoundParsed = undefined;
    }
  }

  return {
    // lowerBound & upperBound are only used to update the config
    lowerBound: lowerBoundParsed && formatBound(lowerBoundParsed),
    upperBound: upperBoundParsed && formatBound(upperBoundParsed),
    // parsed objects are used to calculate bounds
    lowerBoundParsed,
    upperBoundParsed,
  };
};

/* eslint-disable no-param-reassign */
/**
 * Check Y-axis labels option for a valid content.
 * @param {object} axisConfig Config object for Y-axis
 * @param {string} yAxis Y-axis type (primary/secondary)
 * @returns {void}
 */
const checkYaxisLabels = (axisConfig, yAxis) => {
  if (axisConfig) {
    const rawLabels = axisConfig.labels;
    if (Array.isArray(rawLabels)) {
      const oldLabels = [...axisConfig.labels];
      axisConfig.labels = rawLabels.filter(
        l => ['max', 'min', 'zero', 'all'].includes(l),
      );
      if (axisConfig.labels.length !== oldLabels.length) {
        log(`Option "y_axis.${yAxis}.labels": [${oldLabels}] reduced to [${axisConfig.labels}]`);
      }
    } else if (rawLabels !== undefined) {
      logInvalidValue(
        `y_axis.${yAxis}.labels`,
        rawLabels,
        undefined,
        { action: 'unsetting' },
      );
      axisConfig.labels = undefined;
    }
  }
};
/* eslint-enable no-param-reassign */

/* eslint-disable no-param-reassign */
/**
 * Check color_thresholds array.
 * @param {object} config Config object containing color_thresholds
 * @param {string} configName Name of a config object
 * @returns {void}
 */
const checkColorThresholds = (config, configName) => {
  const thresholds = config.color_thresholds;

  if (thresholds === undefined || thresholds === null) {
    // color_thresholds not defined
    // normal situation for per-entity color_thresholds
    // global color_thresholds are at least []
    return;
  }

  if (!Array.isArray(thresholds)) {
    // color_thresholds not a list
    log(`${invOptMsgPreamble(`${configName}.color_thresholds`)}:`
      + ' expected a list; unsetting to []');
    config.color_thresholds = [];
    return;
  }

  config.color_thresholds = thresholds
    .map((threshold, index) => {
      if (typeof threshold === 'string') {
        // shorthand
        return { color: threshold };
      }

      if (threshold
        && typeof threshold === 'object'
        && !Array.isArray(threshold)
      ) {
        let { color, value } = threshold;

        if (color === undefined || typeof color !== 'string') {
          log(`${invOptMsgPreamble(`${configName}.color_thresholds[${index}]`)}:`
            + ' "color" is missing or not a string; adjusting to "var(--primary-text-color)"');
          color = 'var(--primary-text-color)';
        }

        if (value !== undefined && value !== null) {
          if (!isNumeric(value, true)) {
            log(`${invOptMsgPreamble(`${configName}.color_thresholds[${index}]`)}:`
              + ' "value" is not a numeric value; unsetting to undefined');
            value = undefined;
          } else {
            // log a warning in case of a string presentation of a number
            logStringWarning(value, `${configName}.color_thresholds[${index}].value`);
            value = Number(value);
          }
        } else if (value === null) {
          log(`${invOptMsgPreamble(`${configName}.color_thresholds[${index}]`)}:`
            + ' "value" is null, unsetting to undefined');
          value = undefined;
        }
        const result = { color };
        if (value !== undefined) {
          result.value = value;
        }
        return result;
      }

      // other invalid content
      log(`${invOptMsgPreamble(`${configName}.color_thresholds[${index}]`)}:`
        + ' expected an object or a color string');
      return null;
    })
    .filter(threshold => threshold !== null);
};
/* eslint-enable no-param-reassign */

/**
 * Helper function to check numeric min/max bounds.
 * Used for check bounds in state_map object.
 * @param {any} min Lower bound
 * @param {any} max Upper bound
 * @param {string} configName Name of a config object
 * @returns {{min: number, max: number}|null} Bounds, or null if invalid
 */
const checkMinMaxBounds = (min, max, configName) => {
  if (!isNumeric(min, true) || !isNumeric(max, true)) {
    const error = `${invOptMsgPreamble(configName)}:`
      + ' "min" and "max" must be numeric values; removing the entry';
    log(error);
    return null; // whole map entry is dropped
  }
  logStringWarning(min, `${configName}.min`);
  logStringWarning(max, `${configName}.max`);
  const numMin = Number(min);
  const numMax = Number(max);
  if (numMax <= numMin) {
    const error = `${invOptMsgPreamble(configName)}:`
      + ` "max" (${numMax}) must be greater than "min" (${numMin}); removing the entry`;
    log(error);
    return null; // whole map entry is dropped
  }
  return { min: numMin, max: numMax };
};

/**
 * Helper function to check a tolerance.
 * Used for check tolerance in state_map object.
 * @param {any} tolerance Tolerance
 * @param {string} configName Name of a config object
 * @returns {number|undefined} Tolerance
 */
const checkTolerance = (tolerance, configName) => {
  const numTolerance = isNumeric(tolerance, true)
    ? Number(tolerance)
    : NaN;
  if (!Number.isFinite(numTolerance) || numTolerance < 0) {
    log(`${invOptMsgPreamble(configName)}: "tolerance" must be a non-negative number`);
    return undefined;
  }
  logStringWarning(tolerance, `${configName}.tolerance`);
  return numTolerance;
};

/**
 * Check if ranges are crossing, then remove overlapping duplicate elements.
 * Used for check ranges in state_map object.
 * @param {Array} configArray Array object containing ranges
 * @param {string} configName Name of an array object
 * @returns {Array} Updated array with duplicates removed
 */
const checkRangesCrossing = (configArray, configName) => {
  if (!Array.isArray(configArray) || configArray.length <= 1) {
    return configArray;
  }

  const intervals = configArray
    .map((entry, index) => {
      if (entry.min !== undefined && entry.max !== undefined) {
        return {
          low: entry.min,
          high: entry.max,
          isClosed: false, // right bound is not included
          index,
        };
      }
      if (entry.value !== undefined && isNumeric(entry.value, true)) {
        const value = Number(entry.value);
        const tolerance = entry.tolerance || 0;
        return {
          low: value - tolerance,
          high: value + tolerance,
          isClosed: true, // both bounds are included
          index,
        };
      }
      return null;
    })
    .filter(entry => entry !== null);

  // Sort, "low" by ascendance
  intervals.sort((a, b) => a.low - b.low);

  const indexesToRemove = new Set();
  let lastValidInterval = intervals[0];

  for (let i = 1; i < intervals.length; i += 1) {
    const current = lastValidInterval;
    const next = intervals[i];

    const hasOverlap = current.isClosed
      ? current.high >= next.low
      : current.high > next.low;

    if (hasOverlap) {
      const error = `${invOptMsgPreamble(configName)}:`
        + ` zones overlap between elements [${current.index}] and [${next.index}]!`
        + ` Removing the overlapping element [${next.index}] from config`;
      log(error);
      indexesToRemove.add(next.index); // drop a duplicate entry which overlaps with the prev one
    } else {
      lastValidInterval = next;
    }
  }

  // remove entries with overlapping ranges (duplicates only)
  const clearedArray = indexesToRemove.size > 0
    ? configArray.filter((_, index) => !indexesToRemove.has(index))
    : configArray;
  return clearedArray;
};

/* eslint-disable no-param-reassign */
/**
 * Check if state_map is properly defined.
 * @param {object} config Config object containing state_map
 * @param {string} configName Name of a config object
 * @returns {void}
 */
const checkStateMap = (config, configName) => {
  if (config.state_map === undefined || config.state_map === null) {
    // state_map is not defined, normal situation
    return;
  }
  const stateMap = config.state_map && config.state_map.map;
  if (!Array.isArray(stateMap)) { // also works for undefined/null
    // stateMap not a list
    log(`${invOptMsgPreamble(`${configName}.state_map.map`)}: expected a list; unsetting to []`);
    config.state_map = { map: [] };
    return;
  }

  const keepValues = checkBoolOption(
    config.state_map,
    'keep_values',
    undefined,
    {
      allowString: true,
      logOptionName: `${configName}.state_map.keep_values`,
    },
  );
  if (keepValues !== undefined) {
    config.state_map.keep_values = keepValues;
  } else {
    delete config.state_map.keep_values;
  }

  const globalLabel = config.state_map.label;
  if (globalLabel !== undefined) {
    if (isString(globalLabel) || isNumber(globalLabel)) {
      config.state_map.label = String(globalLabel);
    } else {
      log(`${invOptMsgPreamble(`${configName}.state_map.label`)}:`
        + ' expected a non-empty string/number; unsetting to undefined');
      delete config.state_map.label;
    }
  } else {
    delete config.state_map.label;
  }

  const globalHideUnit = checkBoolOption(
    config.state_map,
    'hide_unit',
    undefined,
    {
      allowString: true,
      logOptionName: `${configName}.state_map.hide_unit`,
    },
  );
  if (globalHideUnit !== undefined) {
    config.state_map.hide_unit = globalHideUnit;
  } else {
    delete config.state_map.hide_unit;
  }

  config.state_map.map = stateMap
    .map((entry, index) => {
      if (isString(entry) || isNumber(entry)) {
        // shorthand
        return { value: String(entry) };
      }

      if (entry
        && typeof entry === 'object'
        && !Array.isArray(entry) // just in case to filter out arrays
      ) {
        let {
          value,
          label,
          tolerance,
          min,
          max,
        } = entry;

        const hasValue = value !== undefined && value !== null;
        const hasMinMax = min !== undefined && max !== undefined
          && min !== null && max !== null;

        if (!hasValue && !keepValues) {
          const error = `${invOptMsgPreamble(`${configName}.state_map.map[${index}]`)}:`
            + ' "value" must be specified; removing the entry';
          log(error);
          return null;
        }
        if (!hasValue && !hasMinMax && keepValues) {
          const error = `${invOptMsgPreamble(`${configName}.state_map.map[${index}]`)}:`
            + ' "value" or both "min" and "max" must be specified; removing the entry';
          log(error);
          return null;
        }
        if (hasValue) {
          if (!isString(value) && !isNumber(value)) {
            const error = `${invOptMsgPreamble(`${configName}.state_map.map[${index}]`)}:`
              + ' "value" is missing or not a string/number; removing the entry';
            log(error);
            return null;
          }
          value = String(value);
        }
        if (!hasValue && hasMinMax && keepValues) {
          const bounds = checkMinMaxBounds(
            min,
            max,
            `${configName}.state_map.map[${index}]`,
          );
          if (!bounds) return null;
          ({ min, max } = bounds);
        }

        if (label !== undefined) {
          if (isString(label) || isNumber(label)) {
            label = String(label);
          } else {
            log(`${invOptMsgPreamble(`${configName}.state_map.map[${index}].label`)}:`
              + ' expected a non-empty string/number; unsetting to undefined');
            label = undefined;
          }
        }

        if (!hasValue
          || !keepValues
          || hasMinMax
          || tolerance === undefined || tolerance === null) {
          tolerance = undefined;
        } else {
          tolerance = checkTolerance(tolerance, `${configName}.state_map.map[${index}]`);
        }

        const hideUnit = checkBoolOption(
          entry,
          'hide_unit',
          undefined,
          {
            allowString: true,
            logOptionName: `${configName}.state_map.map[${index}].hide_unit`,
          },
        );

        const result = {};
        if (label !== undefined) {
          result.label = label;
        }
        if (hasValue) {
          result.value = value;
        }
        if (!hasValue && hasMinMax && keepValues) {
          result.min = min;
          result.max = max;
        }
        if (tolerance !== undefined && keepValues) {
          result.tolerance = tolerance;
        }
        if (hideUnit !== undefined) {
          result.hide_unit = hideUnit;
        }
        return result;
      }

      // other invalid content
      log(`${invOptMsgPreamble(`${configName}.state_map.map[${index}]`)}:`
        + ' expected an object or a string/number');
      return null;
    })
    .filter(entry => entry !== null);

  // check wrong crossing of ranges
  if (keepValues === true) {
    config.state_map.map = checkRangesCrossing(
      config.state_map.map,
      `${configName}.state_map.map`,
    );
  }
};
/* eslint-enable no-param-reassign */

/**
 * Warn if line_style is defined along with animate=true.
 * @param {object} config Config object
 * @returns {void}
 */
const checkLineStyle = (config) => {
  config.entities.forEach((entity, index) => {
    if (isEntryAnimated(config, index)) {
      const hasLineStyle = (entity.line_style !== undefined && entity.line_style !== null)
        || (config.line_style !== undefined && config.line_style !== null);
      if (hasLineStyle) {
        log(`Option "entities[${index}].line_style" will be ignored because animation is enabled for it`);
      }
    }
  });
};

/**
 * Check group_by option for a compatibility with hours_to_show
 * @param {object} config Config object
 * @returns {string} Cleared group_by value
 */
const checkGroupBy = (config) => {
  const { group_by: groupBy, hours_to_show: hoursToShow } = config;

  if (groupBy === null) {
    log(`group_by is ${groupBy}, unsetting group_by to "interval"`);
    return 'interval';
  }
  if (groupBy === undefined) {
    return 'interval';
  }

  const logReset = (requiredUnit) => {
    log(`group_by "${groupBy}" requires hours_to_show to be a multiple of ${requiredUnit}`
      + ` (current: ${hoursToShow}); unsetting group_by to "interval"`);
  };

  if (groupBy === 'week') {
    if (hoursToShow < 168 || hoursToShow % 168 !== 0) {
      logReset('168 (1 week)');
      return 'interval';
    }
  } else if (groupBy === 'date') {
    if (hoursToShow < 24 || hoursToShow % 24 !== 0) {
      logReset('24 (1 day)');
      return 'interval';
    }
  } else if (groupBy === '12h') {
    if (hoursToShow < 12 || hoursToShow % 12 !== 0) {
      logReset('12 (12 hours)');
      return 'interval';
    }
  } else if (groupBy === 'hour') {
    if (hoursToShow < 1 || hoursToShow % 1 !== 0) {
      logReset('1 (1 hour)');
      return 'interval';
    }
  } else if (groupBy === '30min') {
    if (hoursToShow < 0.5 || hoursToShow % 0.5 !== 0) {
      logReset('0.5 (30 minutes)');
      return 'interval';
    }
  } else if (groupBy === '15min') {
    if (hoursToShow < 0.25 || hoursToShow % 0.25 !== 0) {
      logReset('0.25 (15 minutes)');
      return 'interval';
    }
  }

  return groupBy;
};

/**
 * Adjust points_per_hour value based on the group_by parameter
 * @param {object} config Config object
 * @returns {number} Possibly adjusted value of points_per_hour
 */
const checkPointsPerHour = (config) => {
  const prevPointsPerHour = config.points_per_hour; // cannot be undefined
  let newPointsPerHour = prevPointsPerHour;
  let pointsPerHourAdjusted = false;

  switch (config.group_by) {
    case 'week':
      newPointsPerHour = 1 / 24 / 7;
      pointsPerHourAdjusted = true;
      break;
    case 'date':
      newPointsPerHour = 1 / 24;
      pointsPerHourAdjusted = true;
      break;
    case '12h':
      newPointsPerHour = 1 / 12;
      pointsPerHourAdjusted = true;
      break;
    case 'hour':
      newPointsPerHour = 1;
      pointsPerHourAdjusted = true;
      break;
    case '30min':
      newPointsPerHour = 2;
      pointsPerHourAdjusted = true;
      break;
    case '15min':
      newPointsPerHour = 4;
      pointsPerHourAdjusted = true;
      break;
    default:
      break;
  }
  if (pointsPerHourAdjusted
    && Math.abs(newPointsPerHour - prevPointsPerHour) > 1e-7) {
    log(`group_by "${config.group_by}": points_per_hour ${prevPointsPerHour}; adjusting value to ${newPointsPerHour}`);
  }

  return newPointsPerHour;
};

/* eslint-disable no-param-reassign */
/**
 * Check the global card title config
 * @param {object} config Config object
 * @returns {void}
 */
const checkName = (config) => {
  if (config.name === undefined) {
    return;
  }
  if (config.name === null || typeof config.name === 'object') {
    logInvalidValue(
      'name',
      config.name,
      undefined,
      { action: 'unsetting' },
    );
    config.name = undefined;
  } else {
    config.name = String(config.name);
  }
};
/* eslint-enable no-param-reassign */

export {
  checkEntities,
  checkNumericOption,
  checkIntegerOption,
  checkBoolOption,
  checkStringOption,
  checkBoolStringOption,
  checkStaticConfig,
  checkBoundOption,
  checkBounds,
  checkYaxisLabels,
  checkColorThresholds,
  checkRangesCrossing, // testing only
  checkStateMap,
  checkLineStyle,
  checkGroupBy,
  checkPointsPerHour,
  checkName,
};
