import {
  DEFAULT_FONT_SIZE,
  DEFAULT_FONT_SIZE_HEADER,
  DEFAULT_BAR_SPACING,
  DEFAULT_GRAPH_HEIGHT,
  DEFAULT_LINE_WIDTH,
  DEFAULT_HOURS_TO_SHOW,
  DEFAULT_POINTS_PER_HOUR,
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
  checkStaticConfig,
} from './checkOption';
import { getFactor } from './others';
import {
  migrateYaxisConfig,
  migrateStateMapConfig,
  migrateStaticConfig,
} from './migrate';
import { computeThresholds } from './colorThresholds';
import { log } from './utils';

const PERMITTED_SMOOTHING = ['cubic', 'quadratic'];

const buildConfig = (config) => {
  // warn about outdated config options
  if (config.line_color_above || config.line_color_below) {
    log(
      '"line_color_above/line_color_below" was removed, please use "color_thresholds"',
    );
  }

  const clonedConfig = JSON.parse(JSON.stringify(config));

  // check config.entities option
  checkEntities(clonedConfig.entities);

  // migrate legacy options, currently belonging to "y_axis" object
  let migratedConfig = migrateYaxisConfig(clonedConfig);
  // migrate "state_map" array to an object structure
  migratedConfig = migrateStateMapConfig(migratedConfig);
  // migrate "static" options to an object structure
  migratedConfig = migrateStaticConfig(migratedConfig);

  const conf = {
    animate: false,
    font_size: 100,
    font_size_header: DEFAULT_FONT_SIZE_HEADER,
    height: DEFAULT_GRAPH_HEIGHT,
    hours_to_show: DEFAULT_HOURS_TO_SHOW,
    points_per_hour: DEFAULT_POINTS_PER_HOUR,
    aggregate_func: 'avg',
    average_method: 'sample',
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
  conf.font_size = checkNumericOption(conf, 'font_size', 100, { minBound: 0.1, allowString: true });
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
  if (conf.y_axis) {
    ['primary', 'secondary'].forEach((axis, index) => {
      const axisConfig = conf.y_axis[axis];
      if (axisConfig) {
        const bounds = checkBounds(axisConfig, axis);
        axisConfig.lower_bound = bounds.lowerBound;
        axisConfig.upper_bound = bounds.upperBound;
        boundsParsed[index].lowerBound = bounds.lowerBoundParsed;
        boundsParsed[index].upperBound = bounds.upperBoundParsed;

        axisConfig.min_bound_range = checkNumericOption(
          axisConfig,
          'min_bound_range',
          undefined,
          { minBound: 0, allowString: true, logOptionName: `${axis}.min_bound_range` },
        );

        axisConfig.decimals = checkIntegerOption(
          axisConfig,
          'decimals',
          undefined,
          { minBound: 0, allowString: true, logOptionName: `${axis}.decimals` },
        );

        checkYaxisLabels(axisConfig, axis);
      }
    });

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

    if (entity.state_map !== undefined) {
      // migrate per-entity state_map
      conf.entities[i] = migrateStateMapConfig(entity);
      // check per-entity state_map
      checkStateMap(conf.entities[i], `entities[${i}]`);
    }
  });
  /* eslint-enable no-param-reassign */

  // check "static" object
  checkStaticConfig(conf);

  // prepare predefined factors
  const entityFactors = conf.entities.map((_, index) => getFactor(conf, index));
  const axisFactors = {
    primary: getFactor(conf),
    secondary: getFactor(conf, -1),
  };

  // check state_map
  checkStateMap(conf, 'config');

  if (typeof conf.line_color === 'string') {
    conf.line_color = [conf.line_color, ...DEFAULT_COLORS];
  }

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

export {
  buildConfig,
};
