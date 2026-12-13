// Functions to migrate a legacy config to the latest config

import { log } from './utils';

/**
 * Migrate options to an object structure.
 * @param {object} config Config object
 * @param {Array<[string, Array<string>]>} migrations List of [oldOption, newPathArray] pairs
 * @param {object} [params={}] Optional parameters
 * @param {string} [params.logPrefix=''] Optional prefix for detailed log output
 * @returns {object} Updated config object
 */
const migrateOptions = (config, migrations, params = {}) => {
  const hasLegacyOptions = migrations.some(([oldOption]) => config[oldOption] !== undefined);
  if (!hasLegacyOptions) {
    return config; // return untouched original object
  }

  const conf = JSON.parse(JSON.stringify(config));
  const { logPrefix = '' } = params;

  migrations.forEach(([oldOption, newPath]) => {
    const oldValue = conf[oldOption];
    if (oldValue === undefined) {
      return; // option is not present in config
    }

    // compose option name
    const fullNewPath = `${logPrefix}${newPath.join('.')}`;
    const fullOldPath = `${logPrefix}${oldOption}`;

    if (oldValue !== null) {
      // check if option already exists in newPath
      const existingValue = newPath.reduce(
        (acc, key) => (acc && typeof acc === 'object' && !Array.isArray(acc)
          ? acc[key] : undefined),
        conf,
      );
      const hasNewValue = existingValue !== undefined && existingValue !== null;

      if (!hasNewValue) {
        // create missing objects and assign oldValue
        const lastKey = newPath[newPath.length - 1];
        const parentObj = newPath.slice(0, -1).reduce((acc, key) => {
          if (!acc[key] || typeof acc[key] !== 'object' || Array.isArray(acc[key])) {
            acc[key] = {};
          }
          return acc[key];
        }, conf);
        // copy a value
        parentObj[lastKey] = oldValue;

        log(`option "${fullOldPath}" is deprecated and has been automatically migrated.`
          + ` Please update your YAML configuration to "${fullNewPath}"`);
      } else {
        // new option is also present
        // legacy option is ignored in favor of the new option
        log(`option "${fullOldPath}" is ignored`
          + ` because you have already configured "${fullNewPath}".`
          + ` Please remove "${fullOldPath}" from your YAML`);
      }
    }

    delete conf[oldOption];
  });

  return conf;
};

/**
 * Migrate legacy options to the new "y_axis" structure.
 * @param {object} config Config object
 * @returns {object} Updated config object with "y_axis"
 */
const migrateYaxisConfig = (config) => {
  const migrations = [
    // primary
    ['lower_bound', ['y_axis', 'primary', 'lower_bound']],
    ['upper_bound', ['y_axis', 'primary', 'upper_bound']],
    ['min_bound_range', ['y_axis', 'primary', 'min_bound_range']],
    ['decimals_primary_labels', ['y_axis', 'primary', 'decimals']],
    // secondary
    ['lower_bound_secondary', ['y_axis', 'secondary', 'lower_bound']],
    ['upper_bound_secondary', ['y_axis', 'secondary', 'upper_bound']],
    ['min_bound_range_secondary', ['y_axis', 'secondary', 'min_bound_range']],
    ['decimals_secondary_labels', ['y_axis', 'secondary', 'decimals']],
    ['value_factor_secondary', ['y_axis', 'secondary', 'value_factor']],
  ];
  return migrateOptions(config, migrations);
};

/**
 * Migrate legacy "state_map" array option to the new object structure.
 * Should be considered as "normalization" than "migration"
 * since legacy "array" syntax for state_map is still used
 * @param {object} config Config object containing "state_map"
 * @returns {object} Updated config object
 */
const migrateStateMapConfig = (config) => {
  const newConfig = { ...config };

  if (config.state_map !== undefined && config.state_map !== null) {
    // "state_map" is defined
    if (Array.isArray(config.state_map)) {
      // state_map -> state_map.map
      newConfig.state_map = { map: config.state_map };
    } else if (typeof config.state_map === 'object') {
      const {
        map,
        keep_values,
        label,
        hide_unit,
      } = config.state_map;
      // map is copied as is
      newConfig.state_map = { map: map === undefined ? [] : map };
      if (keep_values !== undefined) {
        // keep_values is copied as is
        newConfig.state_map.keep_values = keep_values;
      }
      if (label !== undefined) {
        // label is copied as is
        newConfig.state_map.label = label;
      }
      if (hide_unit !== undefined) {
        // hide_unit is copied as is
        newConfig.state_map.hide_unit = hide_unit;
      }
      // only map, keep_values, label & hide_unit are copied
      // inner structure is to be checked in checkStateMap()
    } else {
      // wrong structure of "state_map"
      newConfig.state_map = { map: [] };
    }
  } else {
    // "state_map" is not defined
    newConfig.state_map = { map: [] };
  }

  return newConfig;
};

/**
 * Migrate options to the new "static" structure.
 * @param {object} config Config object
 * @returns {object} Updated config object with "static"
 */
const migrateStaticConfig = (config) => {
  const globalMigrations = [
    ['static_value_label_offset', ['static', 'label_offset_x']],
  ];
  const entityMigrations = [
    ...globalMigrations,
    ['show_static_value_label', ['static', 'show_label']],
    ['show_static_inactive', ['static', 'show_inactive']],
  ];

  // migrate global config
  const conf = migrateOptions(config, globalMigrations);

  let entitiesChanged = false;
  // migrate per-entity config
  const newEntities = conf.entities.map((entityConfig, index) => {
    const migrated = migrateOptions(
      entityConfig,
      entityMigrations,
      { logPrefix: `entities[${index}].` },
    );
    if (migrated !== entityConfig) {
      entitiesChanged = true;
    }
    return migrated;
  });
  return entitiesChanged
    ? { ...conf, entities: newEntities }
    : conf; // link to an original config, or a link to a new copy
};

export {
  migrateYaxisConfig,
  migrateStateMapConfig,
  migrateStaticConfig,
  migrateOptions, // testing only
};
