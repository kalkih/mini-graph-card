import {
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_SIZE_HEADER,
  DEFAULT_BAR_SPACING,
  DEFAULT_GRAPH_HEIGHT,
  DEFAULT_LINE_WIDTH,
  DEFAULT_HOURS_TO_SHOW,
  DEFAULT_POINTS_PER_HOUR,
  DEFAULT_STATIC_VALUE_LABEL_OFFSET,
  DEFAULT_BEZIERC_TENSION,
  DEFAULT_COLORS,
  DEFAULT_SHOW,
} from './const';
import {
  checkEntities,
  checkNumericOption,
  checkIntegerOption,
  checkBoolStringOption,
  checkBounds,
  checkYaxisLabels,
  checkColorThresholds,
  checkStateMap,
  checkLineStyle,
  checkGroupBy,
  checkPointsPerHour,
  checkName,
} from './checkOption';
import { getFactor } from './others';
import {
  migrateYaxisConfig,
  migrateStateMapConfig,
} from './migrate';
import { log } from './utils';

const PERMITTED_SMOOTHING = ['cubic', 'quadratic'];

/**
 * Starting from the given index, increment the index until an array element with a
 * "value" property is found
 *
 * @param {Array} stops
 * @param {number} startIndex
 * @returns {number}
 */
const findFirstValuedIndex = (stops, startIndex) => {
  for (let i = startIndex; i < stops.length; i += 1) {
    if (stops[i].value != null) {
      return i;
    }
  }

  const error = 'Error in threshold interpolation: could not find right-nearest valued stop. '
    + 'Do the first and last thresholds have a set "value"?';
  log(error);
  throw new Error(error);
};

/**
 * Interpolates the "value" of each stop. Each stop can be a color string or an object of type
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
 * @param {Array} stops
 * @returns {Array<{ color: string, value: number }>}
 */
const interpolateStops = (stops) => {
  if (!stops || !stops.length) {
    return stops;
  }
  if (stops[0].value == null || stops[stops.length - 1].value == null) {
    const error = 'The first and last thresholds must have a set "value"';
    log(error);
    throw new Error(error);
  }

  let leftValuedIndex = 0;
  let rightValuedIndex = null;

  return stops.map((stop, stopIndex) => {
    if (stop.value != null) {
      leftValuedIndex = stopIndex;
      return { ...stop };
    }

    if (rightValuedIndex == null || stopIndex > rightValuedIndex) {
      rightValuedIndex = findFirstValuedIndex(stops, stopIndex);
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
  });
};

/**
 * Process color_thresholds array: first reverse it,
 * then either return it "as is" (if type = smooth)
 * or augment it with additional stops to prevent an unneeded color transition (if type = hard)
 * @param {Array<{ color: string, value: number }>} stops Initial color_thresholds array
 * @param {string} type Type of color thresholds transition
 * @returns {Array<{ color: string, value: number }>} Processed color_thresholds array
 */
const computeThresholds = (stops, type) => {
  const valuedStops = interpolateStops(stops);
  valuedStops.sort((a, b) => b.value - a.value);

  if (type === 'smooth') {
    return valuedStops;
  } else {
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
  }
};

export default (config) => {
  // check config.entities option
  checkEntities(config.entities);

  // warn about outdated config options
  if (config.line_color_above || config.line_color_below) {
    log(
      '"line_color_above/line_color_below" was removed, please use "color_thresholds"',
    );
  }

  // migrate legacy options, currently belonging to y_axis object
  let migratedConfig = migrateYaxisConfig(config);
  migratedConfig = migrateStateMapConfig(migratedConfig);

  const conf = {
    animate: false,
    font_size_header: DEFAULT_FONT_SIZE_HEADER,
    height: DEFAULT_GRAPH_HEIGHT,
    hours_to_show: DEFAULT_HOURS_TO_SHOW,
    points_per_hour: DEFAULT_POINTS_PER_HOUR,
    aggregate_func: 'avg',
    group_by: 'interval',
    line_color: [...DEFAULT_COLORS],
    color_thresholds: [],
    color_thresholds_transition: 'smooth',
    line_width: DEFAULT_LINE_WIDTH,
    bar_spacing: DEFAULT_BAR_SPACING,
    compress: false,
    cache: true,
    tap_action: {
      action: 'more-info',
    },
    ...migratedConfig,
    show: { ...DEFAULT_SHOW, ...migratedConfig.show },
  };

  // check numeric options for validity
  conf.font_size = checkNumericOption(migratedConfig, 'font_size', 100, { minBound: 0.1, allowString: true });
  conf.font_size_header = checkNumericOption(conf, 'font_size_header', DEFAULT_FONT_SIZE_HEADER, { minBound: 0.1, allowString: true });

  conf.bar_spacing = checkNumericOption(conf, 'bar_spacing', DEFAULT_BAR_SPACING, { minBound: -1, allowString: true });
  conf.bar_spacing_group = checkNumericOption(conf, 'bar_spacing_group', undefined, { minBound: 0, allowString: true });

  conf.height = checkNumericOption(conf, 'height', DEFAULT_GRAPH_HEIGHT, { minBound: 0, allowString: true });

  conf.line_width = checkNumericOption(conf, 'line_width', DEFAULT_LINE_WIDTH, { minBound: 0, allowString: true });

  conf.hours_to_show = checkNumericOption(conf, 'hours_to_show', DEFAULT_HOURS_TO_SHOW, { minBound: 0.01, allowString: true });
  conf.points_per_hour = checkNumericOption(conf, 'points_per_hour', DEFAULT_POINTS_PER_HOUR, { minBound: 0.001, allowString: true });
  conf.update_interval = checkNumericOption(conf, 'update_interval', undefined, { minBound: 0, allowString: true });

  // axis options - check them & prepare parsed bounds data
  const boundsParsed = [{}, {}];
  if (conf.y_axis && conf.y_axis.primary) {
    const primaryBounds = checkBounds(conf.y_axis.primary, 'primary');
    conf.y_axis.primary.lower_bound = primaryBounds.lowerBound;
    conf.y_axis.primary.upper_bound = primaryBounds.upperBound;
    boundsParsed[0].lowerBound = primaryBounds.lowerBoundParsed;
    boundsParsed[0].upperBound = primaryBounds.upperBoundParsed;

    conf.y_axis.primary.min_bound_range = checkNumericOption(
      conf.y_axis.primary,
      'min_bound_range',
      undefined,
      { minBound: 0, allowString: true, logOptionName: 'primary.min_bound_range' },
    );

    conf.y_axis.primary.decimals = checkIntegerOption(
      conf.y_axis.primary,
      'decimals',
      undefined,
      { minBound: 0, allowString: true, logOptionName: 'primary.decimals' },
    );

    checkYaxisLabels(conf.y_axis.primary, 'primary');
  }
  if (conf.y_axis && conf.y_axis.secondary) {
    const secondaryBounds = checkBounds(conf.y_axis.secondary, 'secondary');
    conf.y_axis.secondary.lower_bound = secondaryBounds.lowerBound;
    conf.y_axis.secondary.upper_bound = secondaryBounds.upperBound;
    boundsParsed[1].lowerBound = secondaryBounds.lowerBoundParsed;
    boundsParsed[1].upperBound = secondaryBounds.upperBoundParsed;

    conf.y_axis.secondary.min_bound_range = checkNumericOption(
      conf.y_axis.secondary,
      'min_bound_range',
      undefined,
      { minBound: 0, allowString: true, logOptionName: 'secondary.min_bound_range' },
    );

    conf.y_axis.secondary.decimals = checkIntegerOption(
      conf.y_axis.secondary,
      'decimals',
      undefined,
      { minBound: 0, allowString: true, logOptionName: 'secondary.decimals' },
    );

    checkYaxisLabels(conf.y_axis.secondary, 'secondary');
  }
  if (conf.y_axis) {
    conf.y_axis.zero_position = checkNumericOption(
      conf.y_axis,
      'zero_position',
      undefined,
      {
        minBound: 0,
        maxBound: 1,
        allowString: true,
        logOptionName: 'y_axis.zero_position',
      },
    );
  }

  conf.decimals = checkIntegerOption(conf, 'decimals', undefined, { minBound: 0, allowString: true });

  conf.static_value_label_offset = checkNumericOption(
    conf,
    'static_value_label_offset',
    DEFAULT_STATIC_VALUE_LABEL_OFFSET,
    { minBound: 0, maxBound: 100, allowString: true },
  );
  if (conf.static_value_label_offset === undefined
    || conf.static_value_label_offset === null) {
    conf.static_value_label_offset = DEFAULT_STATIC_VALUE_LABEL_OFFSET;
  }

  conf.baseline = checkNumericOption(conf, 'baseline', undefined, { allowString: true });

  conf.smoothing = checkBoolStringOption(
    conf,
    'smoothing',
    PERMITTED_SMOOTHING,
    undefined,
    { allowString: true },
  );

  conf.tension = checkNumericOption(
    conf,
    'tension',
    DEFAULT_BEZIERC_TENSION,
    { minBound: 0.1, maxBound: 1.2, allowString: true },
  );

  // process per-entity configs
  /* eslint-disable no-param-reassign */
  conf.entities.forEach((entity, i) => {
    if (typeof entity === 'string') {
      conf.entities[i] = { entity };
    } else {
      // check numeric per-entity options for validity
      entity.line_width = checkNumericOption(
        entity,
        'line_width',
        conf.line_width,
        { minBound: 0, allowString: true, logOptionName: `entities[${i}].line_width` },
      );
      entity.decimals = checkIntegerOption(
        entity,
        'decimals',
        conf.decimals,
        { minBound: 0, allowString: true, logOptionName: `entities[${i}].decimals` },
      );
      entity.baseline = checkNumericOption(
        entity,
        'baseline',
        undefined,
        { allowString: true, logOptionName: `entities[${i}].baseline` },
      );
      entity.smoothing = checkBoolStringOption(
        entity,
        'smoothing',
        PERMITTED_SMOOTHING,
        undefined,
        { allowString: true, logOptionName: `entities[${i}].smoothing` },
      );

      if (entity.color_thresholds) {
        // check color_thresholds
        checkColorThresholds(entity, `entities[${i}]`);
        // eslint-disable-next-line no-param-reassign
        entity.color_thresholds = computeThresholds(
          entity.color_thresholds,
          entity.color_thresholds_transition || conf.color_thresholds_transition,
        );
      }

      if (entity.state_map) {
        // migrate per-entity state_map
        conf.entities[i] = migrateStateMapConfig(entity);
        // check per-entity state_map
        checkStateMap(conf.entities[i], `entities[${i}]`);
      }
    }
  });
  /* eslint-enable no-param-reassign */

  // prepare predefined factors
  const entityFactors = conf.entities.map((_, index) => getFactor(conf, index));
  const axisFactors = {
    primary: getFactor(conf),
    secondary: getFactor(conf, -1),
  };

  // check state_map
  checkStateMap(conf, 'config');

  if (typeof config.line_color === 'string')
    conf.line_color = [config.line_color, ...DEFAULT_COLORS];

  conf.font_size = (conf.font_size / 100) * DEFAULT_FONT_SIZE;

  // check color_thresholds
  checkColorThresholds(conf, 'config');
  conf.color_thresholds = computeThresholds(
    conf.color_thresholds,
    conf.color_thresholds_transition,
  );

  // set valid values for bar_spacing options
  conf.bar_spacing = conf.bar_spacing < 0
    ? -1 : conf.bar_spacing; // "-1" stands for stacked bars
  conf.bar_spacing_group = conf.bar_spacing_group !== undefined && conf.bar_spacing_group !== null
    ? conf.bar_spacing_group
    : conf.bar_spacing < 0
      ? DEFAULT_BAR_SPACING : conf.bar_spacing;

  // warn if line_style is defined along with animate=true
  checkLineStyle(conf);

  // check if group_by & hours_to_show fit together
  conf.group_by = checkGroupBy(conf);

  // override points_per_hour to match group_by option
  conf.points_per_hour = checkPointsPerHour(conf);

  // check a global "name" option
  checkName(conf);

  return {
    config: conf,
    boundsParsed,
    entityFactors,
    axisFactors,
  };
};
