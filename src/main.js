import { LitElement, html, svg } from 'lit-element';
import localForage from 'localforage/src/localforage';
import SparkMD5 from 'spark-md5';
import { interpolateRGB } from './color';
import Graph from './graph';
import style from './style';
import handleClick from './handleClick';
import buildConfig from './buildConfig';
import {
  blankBeforePercent,
  formatNumber,
  formatDateTime,
  parseDateTimeFormatFromCfg,
  getDateFormat, getTimeFormat,
} from './locale';
import './initialize';
import { version } from '../package.json';
import {
  X, Y, V,
  ONE_HOUR,
  MAX_BARS,
  DEFAULT_GRAPH_HEIGHT,
  DEFAULT_MARGIN,
  NBSP,
} from './const';
import {
  isNumeric,
  isNumericEntity,
  isEntryAnimated,
  getIntervalEndDate,
  getBoundsForCustomZeroPosition,
  parseOverallFuncName,
  isOverallState,
} from './others';
import {
  getMin, getAvg, getMax,
  getMilli,
  compress, decompress,
  getFirstDefinedItem,
  log,
  getStringifiedValue,
  renderSimpleTemplate,
} from './utils';
import {
  computeEntityName,
  entityNamesChanged,
} from './entityName';

const isUnavailableState = value => ['unavailable'].includes(value);

// 'export' is only needed for testing
export default class MiniGraphCard extends LitElement {
  constructor() {
    super();
    this.id = Math.random()
      .toString(36)
      .substring(2, 11);
    this.config = {};
    this.bound = [0, 0];
    this.boundSecondary = [0, 0];
    this.length = []; // length of a line (used for animation)
    this.entity = []; // stateObj for each entity in config.entities
    this.line = [];
    this.bar = [];
    this.abs = [];
    this.fill = [];
    this.points = [];
    this.gradient = [];
    this.tooltip = {};
    this.updateQueue = [];
    this.updating = false;
    this.stateChanged = false;
    this.initial = true;
    this._md5Config = undefined;

    // array of erroneous entity_ids
    this._loggedEntityErrors = [];

    // array of flags: true if an entity config contains a valid `static_value` option,
    // false otherwise
    this._isStaticValue = [];
    // set once to "true" when a history is set for a particular entry[index] with static_value
    this._staticValueUpdated = [];

    // array of flags: true if an entry represents a static_value with `show_static_inactive: true`,
    // false otherwise
    this._isShowStaticInactive = [];

    // array of flags: true if an entity graph is "bars", false otherwise
    this._isBarGraph = [];

    // array of flags: true if a graph for the entry must be vertically inverted, false otherwise
    this._isInverted = [];

    // array of "smoothing" values for each graph
    this._graphSmoothing = [];

    // update datetime settings periodically
    this._updateHour24 = true;
    this._updateDateTimeFormat = true;

    // Keeps a native unit/order for an entity: used for historical data
    // for a currently unavailable entity
    this._preservedUom = [];
    this._preservedOrder = [];

    // margins for a graph container
    this._graphMargin = [DEFAULT_MARGIN, DEFAULT_MARGIN];

    // array of hide_unit flags for mapped values (processing state_map)
    this._mappedHideUnit = [];

    // predefined per-entity state_map configs
    this._entityStateMap = [];
    // state_map objects assoc. with Y-axes
    this._axisStateMap = {};

    // data prepared by buildConfig()
    this._axisBoundsParsed = undefined; // parsed Y-axis bounds
    this._entityFactors = undefined; // predefined factors
    this._axisFactors = undefined; // predefined factors

    // resizing
    this._computedHeight = undefined;
    this._graphResizeObserver = undefined;
    this._graphContainer = undefined;
    // last SVG sizes
    this._lastPxWidth = undefined;
    this._lastPxHeight = undefined;

    // track orientation change events on a mobile client
    this._handleOrientationResize = () => {
      if (this.config && (this.config.height === undefined || this.config.height === null)) {
        this._computedHeight = undefined;
        this.length = [];
        setTimeout(() => {
          if (this.line) {
            this.line = [...this.line];
          }
        }, 300);
      }
    };
  }

  static get styles() {
    return style;
  }

  set hass(hass) {
    this._hass = hass;
    let updated = false;
    const queue = [];

    this.config.entities.forEach((entityConfig, index) => {
      this.config.entities[index].index = index; // Required for filtered views
      const stateObj = hass && entityConfig.entity && hass.states[entityConfig.entity] || undefined;

      // log invalid entity_ids (once per error to prevent spam)
      if (hass && entityConfig.entity) {
        const errorIndex = this._loggedEntityErrors.indexOf(entityConfig.entity);
        if (!stateObj) {
          // invalid entity
          // check if the error was already handled
          if (errorIndex === -1) {
            // not handled yet - save the error & log it
            this._loggedEntityErrors.push(entityConfig.entity);
            log(`Server returned 'undefined' for entity '${entityConfig.entity}'. Check entity_id`);
          }
        } else {
          // if this valid entity was erroneous earlier - remove it from _loggedEntityErrors
          // eslint-disable-next-line no-lonely-if
          if (errorIndex !== -1) {
            // remove earlier saved entity_id
            this._loggedEntityErrors.splice(errorIndex, 1);
          }
        }
      }

      // initiate an update if stateObj changed
      if (stateObj && this.entity[index] !== stateObj) {
        this.entity[index] = stateObj;
        queue.push(`${stateObj.entity_id}-${index}`);
        updated = true;
      } else if (!entityConfig.entity
          && this._isStaticValue[index] && !this._staticValueUpdated[index]) {
        this.entity[index] = undefined;
        queue.push(`static_value-${index}`);
        this._staticValueUpdated[index] = true; // updated only once
        updated = true;
      }
    });

    if (updated) {
      this.stateChanged = true;

      // initiate an immediate refresh of a "state" label, do not wait for readiness of a graph
      this.entity = [...this.entity];

      if (!this.config.update_interval && !this.updating) {
        setTimeout(() => {
          // gather asyncronously collected updates
          this.updateQueue = [...queue, ...this.updateQueue];
          this.updateData();
        }, this.initial ? 0 : 1000);
      } else {
        this.updateQueue = [...queue, ...this.updateQueue];
      }
    }
  }

  static get properties() {
    return {
      id: String, // in case "id" is changed somehow from outside
      _hass: {}, // update when a hass object (incl. a locale) is changed
      entity: [],
      line: [],
      length: Number, // process animation
      tooltip: {}, // update on selecting a point/bar/legend entry
      color: String,
    };
  }

  /**
  * Returns min & max "line_width" values defined globally for a card
  * & for all entities individually
  * @returns {object} min & max "line_width" values
  */
  _getMinMaxLineWidth() {
    const arr = this.config.entities
      .filter(entityConfig => entityConfig.show_graph !== false)
      .map((entityConfig) => {
        const value = entityConfig.line_width;
        return isNumeric(value)
          ? value : this.config.line_width;
      });
    if (arr.length === 0) {
      return ({
        min: this.config.line_width,
        max: this.config.line_width,
      });
    }
    return ({
      min: Math.min(...arr),
      max: Math.max(...arr),
    });
  }

  /**
  * Returns per-entity state_map configs
  * @returns {Array<object|null>} Array of state_map configs or nulls
  */
  _getEntityStateMap() {
    const yaxisConfig = this.config.y_axis;
    const primaryYaxisStateMap = yaxisConfig
      && yaxisConfig.primary
      && yaxisConfig.primary.state_map;
    const secondaryYaxisStateMap = yaxisConfig
      && yaxisConfig.secondary
      && yaxisConfig.secondary.state_map;
    return this.config.entities.map((entityConfig) => {
      const yaxisStateMap = entityConfig.y_axis === 'secondary'
        ? secondaryYaxisStateMap
        : primaryYaxisStateMap;
      const stateMap = getFirstDefinedItem(
        entityConfig && entityConfig.state_map,
        yaxisStateMap,
        this.config.state_map,
      );
      return stateMap
        && stateMap.map.length > 0
        ? stateMap
        : null;
    });
  }

  /**
  * Returns per-axis state_map configs for both Y-axes
  * @returns {{primary: object, secondary: object}} per-axis state_map configs
  */
  _getAxisStateMap() {
    const axisStateMap = {};
    const axesConfig = this.config.y_axis;

    for (let axisIndex = 0; axisIndex < 2; axisIndex += 1) {
      const axisKey = axisIndex === 0
        ? 'primary'
        : 'secondary';

      // get per-entity configs (for entities associated with the axis)
      const entityCfgs = axisIndex === 0
        ? this.primaryYaxisEntities
        : this.secondaryYaxisEntities;
      const stateMapCfgs = entityCfgs.filter(
        (entityConfig) => {
          const stateMapConfig = entityConfig.state_map;
          return stateMapConfig !== undefined
            && stateMapConfig !== null;
        },
      ).map(
        entityConfig => entityConfig.state_map,
      );

      // analyse per-entity configs
      let stateMapConfig;
      if (stateMapCfgs.length === 1 && entityCfgs.length === 1
        && !stateMapCfgs[0].keep_values) {
        // there is only one entity on the axis
        // and it has own strict state_map
        [stateMapConfig] = stateMapCfgs;
      } else if (stateMapCfgs.length > 1
        || (stateMapCfgs.length === 1 && entityCfgs.length > 1)) {
        // more than 1 entity has own state_map
        // or 1 entity has own state_map + there are other entities
        stateMapConfig = null;
      } else {
        // no per-entity configs (stateMapCfgs.length = 0)
        stateMapConfig = null;
      }

      if (!stateMapConfig && stateMapCfgs.length === 0) {
        // none entity has own per-entity state_map
        // check for per-axis state_map
        const perAxisStateMap = axesConfig
          && axesConfig[axisKey]
          && axesConfig[axisKey].state_map;
        // use per-axis state_map
        stateMapConfig = perAxisStateMap;

        if (!stateMapConfig) {
          // none entity has own per-entity state_map
          // and no per-axis state_map
          // try using global state_map
          const globalStateMap = this.config.state_map;
          stateMapConfig = globalStateMap;
        }
      }

      // check if the found state_map config is "strict" & has a non-empty map
      stateMapConfig = stateMapConfig
        && stateMapConfig.map.length > 0
        && !stateMapConfig.keep_values
        ? stateMapConfig
        : null;

      // determined a final per-axis state_map
      axisStateMap[axisKey] = stateMapConfig;
    }
    return axisStateMap;
  }

  setConfig(config) {
    ({
      config: this.config,
      boundsParsed: this._axisBoundsParsed, // parsed Y-axis bounds
      entityFactors: this._entityFactors, // predefined factors
      axisFactors: this._axisFactors, // predefined factors
    } = buildConfig(config));

    // check if an entry is a static value
    this._isStaticValue = this.config.entities.map(
      entityConfig => isNumeric(entityConfig.static_value),
    );

    // check if an entry represents a static_value with `show_static_inactive: true`
    this._isShowStaticInactive = this.config.entities.map(
      (entityConfig, index) => this._isStaticValue[index]
        && entityConfig.show_static_inactive === true,
    );

    // check if an entry's graph is "bars"
    this._isBarGraph = this.config.entities.map(entityConfig => (entityConfig.graph === 'bar'
      || (this.config.show.graph === 'bar' && entityConfig.graph !== 'line')));

    // check if an entry's graph must be vertically inverted
    this._isInverted = this.config.entities.map((entityConfig) => {
      const axisType = entityConfig.y_axis === 'secondary'
        ? 'secondary'
        : 'primary';
      return (
        this.config.y_axis
        && this.config.y_axis[axisType]
        && this.config.y_axis[axisType].invert
      ) || false;
    });

    // array of "smoothing" values for each graph
    this._graphSmoothing = this.config.entities.map((entityConfig, index) => {
      if (this._isBarGraph[index]) return false;
      return getFirstDefinedItem(
        entityConfig.smoothing,
        this.config.smoothing,
        this._getDefaultSmoothing(index),
      );
    });

    this._md5Config = SparkMD5.hash(JSON.stringify(this.config));

    // initialize memoized data
    this._datetimeFormatFromCfgParsedCache = undefined;
    this._visibleEntitiesCache = undefined;
    this._visibleBarEntitiesCache = undefined;
    this._primaryYaxisEntitiesCache = undefined;
    this._secondaryYaxisEntitiesCache = undefined;
    this._visibleLegendsCache = undefined;

    // predefined per-entity state_map configs
    this._entityStateMap = this._getEntityStateMap();
    // predefined per-axis state_map configs
    this._axisStateMap = this._getAxisStateMap();

    // check a possibility to draw bars; adjust points_per_hour if needed
    const barGraphsCount = this.visibleBarEntities.length;
    if (barGraphsCount) {
      // number of bar graphs
      if (this.config.hours_to_show * this.config.points_per_hour * barGraphsCount > MAX_BARS) {
        this.config.points_per_hour = MAX_BARS / (this.config.hours_to_show * barGraphsCount);
        log(`Not enough space to draw bars, adjusting points_per_hour to ${this.config.points_per_hour}`);
      }
    }

    // update datetime settings periodically
    this._updateHour24 = config.hour24 === undefined;
    this._updateDateTimeFormat = config.datetime_format === undefined;

    if (this._hass) {
      this.hass = this._hass; // call "set hass()"
    }

    // calculate margins for a graph container
    const {
      min: min_line_width,
      max: max_line_width,
    } = this._getMinMaxLineWidth();
    this._graphMargin = this.visibleBarEntities.length === this.visibleEntities.length
      ? [DEFAULT_MARGIN, DEFAULT_MARGIN]
      : this.config.show.fill
        ? [0, max_line_width]
        : [min_line_width, max_line_width];

    // create Graph objects
    this.Graph = this.createGraph(this.getGraphHeight());
  }

  /**
   * Create an array of Graph objects
   * @param {number} height Graph's height
   * @returns {Array} Array of Graph objects
   */
  createGraph(height) {
    return this.config.entities.map(
      (entityConfig, index) => new Graph({
        graphType: this._isBarGraph[index] ? 'bar' : 'line',
        width: 500,
        height,
        margin: this._graphMargin,
        hours_to_show: this.config.hours_to_show,
        points_per_hour: this.config.points_per_hour,
        aggregateFuncName: entityConfig.aggregate_func || this.config.aggregate_func,
        calculateOverall: isOverallState(this.config.show.state),
        overallAggregateFuncName: parseOverallFuncName(this.config.show.state),
        smoothing: this._graphSmoothing[index],
        logarithmic: getFirstDefinedItem(
          entityConfig.logarithmic,
          this.config.logarithmic,
          false,
        ),
        bar_spacing: this.config.bar_spacing,
        bar_spacing_group: this.config.bar_spacing_group,
        total_bars_in_group: this.visibleBarEntities.length,
        baseline: getFirstDefinedItem(
          entityConfig.baseline,
          this.config.baseline,
        ),
        invert: this._isInverted[index],
      }),
    );
  }

  /**
   * Safely return a graph's height.
   * @returns {number} Graph's height
   */
  getGraphHeight() {
    return this.config.height !== undefined
      ? this.config.height
      : this._computedHeight !== undefined
        ? this._computedHeight
        : DEFAULT_GRAPH_HEIGHT;
  }

  /**
   * Check if smoothing can be defaulted to `true` for an entity
   * @param {number} index Index of an entry in config.entities
   * @returns {boolean} True if smoothing is applicable for an entity, false otherwise
   */
  _getDefaultSmoothing(index) {
    const { entity } = this.config.entities[index];
    if (entity) {
      // Turn off default smoothing for non-numeric entities.
      // Smoothing should be manually turned on in config
      // in case of addressing a numerical attribute.
      // Warning: this._hass may be undefined by a time of a call -
      // then the method considers all sensors as numeric.
      // Not a big problem since the method is needed in a very rare case
      return isNumericEntity(this._hass, entity);
    }
    // processing a possible `static_value` entry
    return false;
  }

  get datetimeFormatFromCfgParsed() {
    if (this._datetimeFormatFromCfgParsedCache === undefined) {
      // parse a possibly defined "datetime_format" option from config
      this._datetimeFormatFromCfgParsedCache = parseDateTimeFormatFromCfg(
        this.config.datetime_format,
      );
    }
    return this._datetimeFormatFromCfgParsedCache;
  }

  /**
  * Automatically update datetime formatting options (when they are not explicitly set by a user)
  * on every render
  * @param {boolean|undefined} forced True to forcibly update a format
  */
  updateFormatFromLocale(forced = undefined) {
    if (this._updateDateTimeFormat || forced) {
      this._datetimeFormatDateOptions = getDateFormat(
        this.config,
        this.datetimeFormatFromCfgParsed,
        this._hass,
      );
    }
    if (this._updateHour24 || this._updateDateTimeFormat || forced) {
      this._datetimeFormatTimeOptions = getTimeFormat(
        this.config,
        this.datetimeFormatFromCfgParsed,
        this._hass,
      );
    }
  }

  /**
   * Initialize ResizeObserver to track container's height changes
   * @returns {void}
   */
  observeGraphHeight() {
    if (this.config.show.graph === false
      || (this.config.height !== undefined && this.config.height !== null)) {
      // no need to track
      return;
    }

    const graphContainer = this.shadowRoot.querySelector('.graph__container');
    if (!graphContainer) {
      // graph__container not created yet
      return;
    }

    const isContainerChanged = this._graphContainer !== graphContainer;
    const oldGraphContainer = this._graphContainer;
    this._graphContainer = graphContainer;

    if (this._graphResizeObserver) {
      if (isContainerChanged) {
        // graph__container is changed, reconnect observer
        // disconnect from the old container
        this._graphResizeObserver.unobserve(oldGraphContainer);
        // connect to the new container
        this._graphResizeObserver.observe(graphContainer);
      } else {
        // do not do anything, just ignore
      }
      return;
    }

    this._graphResizeObserver = new window.ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }

      let pxWidth = entry.contentRect.width;
      let pxHeight = entry.contentRect.height;

      const isShrinking = this._lastPxWidth !== undefined
        && (pxWidth < this._lastPxWidth || pxHeight < this._lastPxHeight);
      const svgElement = graphContainer.querySelector('svg');
      if (svgElement && isShrinking) {
        // hide a graph, then measure an empty container, then unhide a graph
        svgElement.style.display = 'none';
        pxWidth = graphContainer.clientWidth;
        pxHeight = graphContainer.clientHeight;
        svgElement.style.display = 'block';
      }

      this._lastPxWidth = pxWidth;
      this._lastPxHeight = pxHeight;

      if (pxWidth > 0 && pxHeight > 0) {
        let newHeight = 500 * (pxHeight / pxWidth);
        newHeight = Math.max(DEFAULT_GRAPH_HEIGHT, newHeight);
        newHeight = parseInt(newHeight, 10);

        if (this._computedHeight === undefined && newHeight === DEFAULT_GRAPH_HEIGHT) {
          this._computedHeight = newHeight;
          // do not do anything, just exit
          return;
        }

        // difference in height
        const heightDelta = this._computedHeight !== undefined
          ? Math.abs(newHeight - this._computedHeight)
          : Infinity;

        // re-create Graph only if a difference is significant
        if (this._computedHeight === undefined || heightDelta > 3) {
          this._computedHeight = newHeight;
          this.length = []; // re-initiate animation

          window.requestAnimationFrame(() => {
            // save histories
            const savedHistories = this.Graph.map(graph => (graph ? graph.history : undefined));
            // re-create Graph objects
            this.Graph = this.createGraph(newHeight);
            // upload histories
            this.Graph.forEach((graph, index) => {
              if (graph && savedHistories[index]) {
                /* eslint-disable no-param-reassign */
                graph.history = savedHistories[index];
                /* eslint-enable no-param-reassign */
              }
            });
            this.updateData();
          });
        }
      }
    });

    this._graphResizeObserver.observe(graphContainer);
  }

  /**
   * Disconnect and clean up ResizeObserver.
   * @returns {void}
   */
  unobserveGraphHeight() {
    if (this._graphResizeObserver) {
      this._graphResizeObserver.disconnect();
      this._graphResizeObserver = undefined;
      this._graphContainer = undefined;
    }
  }

  connectedCallback() {
    super.connectedCallback();
    if (this.config.update_interval) {
      // call updateOnInterval() right at the 1st rendering, and then periodically
      window.requestAnimationFrame(() => {
        this.updateOnInterval();
      });
      // remove the timer if it was created before
      if (this.interval) {
        clearInterval(this.interval);
      }
      // set the timer - call updateOnInterval() periodically
      // dependently on the "update_interval" value
      this.interval = setInterval(
        () => this.updateOnInterval(),
        this.config.update_interval * 1000,
      );
    }
    // track orientation change events on a mobile client
    window.addEventListener('resize', this._handleOrientationResize);
  }

  disconnectedCallback() {
    if (this.interval) {
      clearInterval(this.interval);
    }
    // disconnect resize observer
    this.unobserveGraphHeight();
    // remove listener for orientation change events
    if (this._handleOrientationResize) {
      window.removeEventListener('resize', this._handleOrientationResize);
    }
    super.disconnectedCallback();
  }

  shouldUpdate(changedProps) {
    if (changedProps.has('tooltip')
      || changedProps.has('line')
      || changedProps.has('entity')) {
      this.color = this.computeColor(
        this.tooltip.value !== undefined
          ? this.tooltip.value : this.getEntityState(0),
        this.tooltip.entityIndex || 0,
      );
    }

    // check for changes in _hass
    if (changedProps.size === 1 && changedProps.has('_hass')) {
      const oldHass = changedProps.get('_hass');
      const newHass = this._hass;

      // 1st run
      if (!oldHass) return true;

      const oldLocale = oldHass.locale;
      const newLocale = newHass.locale;

      if (!oldLocale || !newLocale) return true;

      // check for changes in "config.time_zone"
      const oldServerTz = oldHass.config && oldHass.config.time_zone;
      const newServerTz = newHass.config && newHass.config.time_zone;

      // also check for changes in locale
      const configChanged = oldLocale.language !== newLocale.language
        || oldLocale.number_format !== newLocale.number_format
        || oldLocale.time_format !== newLocale.time_format
        || oldLocale.date_format !== newLocale.date_format
        || oldLocale.time_zone !== newLocale.time_zone
        || oldServerTz !== newServerTz;

      // check for changes in names
      const namesChanged = entityNamesChanged(oldHass, newHass);

      return configChanged || namesChanged;
    }

    return true;
  }

  willUpdate(changedProperties) {
    super.willUpdate(changedProperties);
    // restore hide_unit flags for mapped values
    this._mappedHideUnit = [];
  }

  firstUpdated(changedProperties) {
    super.firstUpdated(changedProperties);
    this.initial = false;
    this.updateFormatFromLocale(true);
  }

  updated(changedProperties) {
    super.updated(changedProperties);

    // track a graph container's height
    this.observeGraphHeight();

    const hasAnimation = this.config.entities.some(
      (_, index) => isEntryAnimated(this.config, index),
    );
    if (hasAnimation && changedProperties.has('line')) {
      if (this.length.length < this.config.entities.length) {
        this.shadowRoot.querySelectorAll('svg path.line').forEach((ele) => {
          const index = ele.id;
          this.length[index] = isEntryAnimated(this.config, index) ? ele.getTotalLength() : 'none';
        });
        this.length = [...this.length];
      } else {
        this.length = Array(this.config.entities.length).fill('none');
      }
    }
  }

  render({ config } = this) {
    if (!config || !this.entity || !this._hass) {
      return html``;
    }

    this.updateFormatFromLocale();

    return html`
      <ha-card
        class="flex"
        ?group=${config.group}
        ?fill=${config.show.graph && config.show.fill}
        ?points=${config.show.points === 'hover'}
        ?labels=${config.show.labels === 'hover'}
        ?labels-secondary=${config.show.labels_secondary === 'hover'}
        ?hover=${config.tap_action.action !== 'none'}
        style="font-size: ${config.font_size}px;"
        @click=${e => this.handlePopup(e, config.tap_action.entity || this.entity[0])}
      >
        ${this.renderHeader()} ${this.renderStates()} ${this.renderGraph()} ${this.renderInfo()}
      </ha-card>
    `;
  }

  /**
  * Renders a header containing a name and an icon
  * @returns {TemplateResult} Lit template result
  */
  renderHeader() {
    const {
      show, align_icon, align_header, font_size_header,
    } = this.config;
    const showIcon = show.icon && align_icon !== 'state';

    let iconLoc;
    if (align_icon === undefined) {
      iconLoc = align_header === 'right' && show.name
        ? 'left'
        : 'right';
    } else {
      iconLoc = align_icon;
    }
    const nameLoc = align_header === 'center'
      ? 'center'
      : iconLoc === 'left'
        ? 'right'
        : 'left';

    return show.name || showIcon
      ? html`
          <div
            class="header"
            style="font-size: ${font_size_header}px;"
          >
            ${show.name ? this.renderName(nameLoc) : html``}${showIcon ? this.renderIcon(iconLoc) : html``}
          </div>
        `
      : html``;
  }

  /**
  * Renders an icon
  * @param {string} iconLoc Location of an icon (left/right/state)
  * @returns {TemplateResult} Lit template result
  */
  renderIcon(iconLoc) {
    if (this.config.icon_image !== undefined) {
      return html`
        <div
          class="icon"
          loc=${iconLoc}
        >
          <img src=${this.config.icon_image} height="25"/>
        </div>
      `;
    }

    const { icon: showIcon, icon_adaptive_color } = this.config.show;

    if (!showIcon
      || !this.entity
      || (!this.entity[0] && !this._isStaticValue[0])) {
      return html``;
    }

    const { icon, icon_color } = this.config;
    const iconColor = icon_color || (icon_adaptive_color ? this.color : undefined);
    const stateObj = this.entity[0];
    // HA resolves an entity icon (incl. icon translations, e.g. for device classes);
    // a static value without an `icon` option gets the default sensor icon
    const resolvedIcon = !stateObj && !icon ? 'mdi:eye' : icon;

    return html`
      <div
        class="icon"
        loc=${iconLoc}
        style=${iconColor !== undefined ? `color: ${iconColor};` : ''}
      >
        <ha-state-icon
          .icon=${resolvedIcon}
          .stateObj=${stateObj}
          .hass=${this._hass}
        ></ha-state-icon>
      </div>
    `;
  }

  /**
  * Renders a name
  * @param {string} nameLoc Location of a name in a header (left/right/center)
  * @returns {TemplateResult} Lit template result
  */
  renderName(nameLoc) {
    if (!this.config.show.name) {
      return html``;
    }

    const name = this.tooltip.entityIndex !== undefined
      ? this.computeName(this.tooltip.entityIndex)
      : this.config.name || this.computeName(0);
    const color = this.config.show.name_adaptive_color
      ? `opacity: 1; color: ${this.color};`
      : '';
    return html`
      <div
        class="name"
        loc=${nameLoc}
      >
        <span
          class="ellipsis"
          style=${color}
          title=${name}
        >${name}</span>
      </div>
    `;
  }

  /**
  * Renders states
  * @returns {TemplateResult} Lit template result
  */
  renderStates() {
    if (!this.config.show.state) {
      return html``;
    }
    return html`
      <div
        class="states flex"
        loc=${this.config.align_state}
      >
        ${this.renderState(0)}
        <div class="states--secondary">
          ${this.config.entities.slice(1).map((_, i) => this.renderState(i + 1))}
        </div>
        ${this.config.align_icon === 'state' ? this.renderIcon('state') : html``}
      </div>
    `;
  }

  /**
  * Returns an object attribute value
  * @returns {any} Value of an attribute/subattribute
  * @param obj stateObj.attributes
  * @param path Attribute defined as either a singular attribute or a tree-like path
  */
  getObjectAttr(obj, path) {
    if (!obj) {
      return;
    }
    return path.split('.').reduce((res, key) => res && res[key], obj);
  }

  /**
  * Check if an attribute path represents a nested object path (contains a dot separator)
  * @returns {boolean} True if a path contains a dot separator, false otherwise
  * @param {string} path Attribute defined as either a singular attribute or a tree-like path
  */
  isObjectAttr(path) {
    return path.includes('.');
  }

  /** Returns a state/attribute value or a static_value
  * @returns {any} value of a state/attribute or a static_value
  * @param {number} index Index of an entry in config.entities
  */
  getEntityState(index) {
    const { config } = this;
    const entityConfig = config.entities[index];
    const isStateLast = config.show.state === 'last';
    const isStateOverall = isOverallState(config.show.state);

    // process "overall" value
    if (isStateOverall) {
      return this.Graph[index]
        ? this.Graph[index].overall
        : undefined;
    }

    // process "last" value
    if (isStateLast) {
      if (this._isBarGraph[index]) {
        // process bar graph
        if (!this.bar || !this.bar[index]
          || !this.bar[index].items || !this.bar[index].items.length) {
          // data not ready yet
          return undefined;
        }
        // last "bar" value
        return this.bar[index].items[this.bar[index].items.length - 1].value;
      }

      // process line graph
      if (this.points && this.points[index] && this.points[index].length) {
        // last "point" value
        // only if "points" exist (show_points: true)
        return this.points[index][this.points[index].length - 1][V];
      }
      const showPoints = config.show.points && entityConfig.show_points !== false;
      if (showPoints) {
        // data not ready yet
        return undefined;
      }
    }

    // process static value
    if (this._isStaticValue[index]) {
      return entityConfig.static_value;
    }

    // process current value
    const stateObj = this.entity && this.entity[index];
    if (!stateObj) {
      return undefined;
    }
    // process current attribute's value
    if (entityConfig.attribute) {
      // current attribute value
      return this.getObjectAttr(stateObj.attributes, entityConfig.attribute);
    }
    // process current state's value
    return stateObj.state;
  }

  /**
  * Renders a state/attribute value or a static_value (if "show_state: true")
  * @returns {TemplateResult} Lit template result
  * @param {number} index Index of an entry in config.entities
  */
  renderState(index) {
    const isPrimary = index === 0; // rendering main entry state element?
    if (isPrimary || this.config.entities[index].show_state) {
      // get a state/attribute value or a static_value
      const state = this.getEntityState(index);
      // use tooltip data for main entry state element, if tooltip is active
      // "tooltip" - a selected point/bar
      const { entityIndex: tooltipEntityIndex, value: tooltipValue } = this.tooltip;
      const isTooltip = isPrimary && tooltipEntityIndex !== undefined;
      // either a state/attr/static_value for a selected point/bar
      // - or a "native" state/attr/static_value
      const value = isTooltip ? tooltipValue : state;
      const entityIndex = isTooltip ? tooltipEntityIndex : index;
      const entityConfig = this.config.entities[entityIndex];
      // check if a unit should precend a value
      const { directOrder } = this.computeStateOrder(entityIndex, value);
      return html`
        <div
          reversed=${!directOrder}
          class="state ${!isPrimary ? 'state--small' : ''}"
          @click=${e => this.handlePopup(e, this.entity[index])}
          style=${entityConfig.state_adaptive_color ? `color: ${this.computeColor(value, entityIndex)}` : ''}
        >
          ${entityConfig.show_indicator ? this.renderIndicator(value, entityIndex) : ''}
          <span class="state__value ellipsis">
            ${this.computeState(value, { index: entityIndex })}
          </span>
          <span class="state__uom ellipsis">
            ${!this._mappedHideUnit[entityIndex] ? this.computeUom(entityIndex, value) : ''}
          </span>
          ${isPrimary && this.renderStateTime() || ''}
        </div>
      `;
    }
    return html``;
  }

  /**
  * Renders a "time interval" element for a selected point/bar
  * @returns {TemplateResult} Lit template result
  */
  renderStateTime() {
    // "tooltip" - a selected point/bar
    if (this.tooltip.value === undefined) {
      return html``;
    }
    /* eslint-disable indent */
    return html`
      <div class="state__time">
        ${this.tooltip.label
          ? html`<span class="tooltip--label">${this.tooltip.label}</span>`
          : this.tooltip.time[0]
            ? html`<span>${this.tooltip.time[0]}</span> - <span>${this.tooltip.time[1]}</span>`
            : html`<span>${this.tooltip.time[1]}</span>`}
      </div>
    `;
     /* eslint-enable indent */
  }

  /**
  * Renders a Graph element (along with a legend)
  * @returns {TemplateResult} Lit template result
  */
  renderGraph() {
    const hasInitialData = this.entity
      && (this.entity[0] || this._isStaticValue[0]);
    const ready = (hasInitialData
      && !this.Graph.some(
        (element, index) => element.history === undefined
          && this.config.entities[index].show_graph !== false,
      ))
    || this.config.show.loading_indicator === false;
    const graphAdditionalClass = this.config.height === undefined || this.config.height === null
      ? 'graph--auto-height'
      : 'graph--custom-height';
    /* eslint-disable indent */
    return this.config.show.graph
      ? html`
          <div class="graph ${graphAdditionalClass}">
            ${ready
              ? html`
                  <div class="graph__container">
                    ${this.renderSvg()}
                    ${this.renderStaticLabels()}
                    ${this.renderLabels()}
                    ${this.renderLabelsSecondary()}
                  </div>
                  ${this.renderLegend()}
                `
              : html`<ha-spinner aria-label="Loading" size="small"></ha-spinner>`}
          </div>`
      : html``;
    /* eslint-enable indent */
  }

  /**
  * Renders a legend text entry for an entity/static value
  * @returns {string} Legend text string
  * @param {number} index Index of an entry in config.entities
  */
  computeLegend(index) {
    let legend = this.computeName(index);
    const state = this.getEntityState(index);
    const entityConfig = this.config.entities[index];
    const showLegendState = entityConfig && entityConfig.show_legend_state === true;
    if (showLegendState) {
      legend += ` (${this.computeStateWithUom(state, { index })})`;
    }
    return legend;
  }

  /**
  * Renders a whole legend for all entities
  * @returns {TemplateResult} Lit template result
  */
  renderLegend() {
    // do not show a legend for only 1 entry or when a legend is globally disabled
    if (this.visibleLegends.length <= 1 || !this.config.show.legend) {
      return html``;
    }
    const location = this.config.show.legend === 'below' ? 'below' : 'above';
    /* eslint-disable indent */
    return html`
      <div class="graph__legend" loc=${location}>
        ${this.visibleLegends.map((entityConfig) => {
          const legend = this.computeLegend(entityConfig.index);
          return html`
            <div class="graph__legend__item"
              @click=${e => this.handlePopup(e, this.entity[entityConfig.index])}
              @mouseenter=${() => this.setTooltip(entityConfig.index, -1, this.getEntityState(entityConfig.index), 'Current')}
              @mouseleave=${() => (this.tooltip = {})}>
              ${this.renderIndicator(this.getEntityState(entityConfig.index), entityConfig.index)}
              <span class="ellipsis">${legend}</span>
            </div>
          `;
        })}
      </div>
    `;
    /* eslint-enable indent */
  }

  /**
  * Renders an indicator for an entity/static value
  * @returns {SVGTemplateResult} SVG element
  * @param {string | number} state Value of a state/attribute or a static_value
  * @param {number} index Index of an entry in config.entities
  */
  renderIndicator(state, index) {
    return svg`
      <svg width="10" height="10">
        <rect width="10" height="10" fill=${this.computeColor(state, index)} />
      </svg>
    `;
  }

  /**
  * Get Y coordinate (in %) for a point with "value"
  * @param {number} valueY Value
  * @param {object} graphObj Graph object
  * @param {number} graphHeight Graph's height
  * @returns {number|undefined} Y coordinate
  */
  getCoordY(valueY, graphObj, graphHeight) {
    const [coord] = graphObj.calcY([[0, 0, valueY]]);
    const [, topSVG] = coord; // top in SVG coords
    const topPercent = (topSVG / graphHeight) * 100; // top in %
    return !isNumeric(topPercent)
      ? undefined
      : topPercent;
  }

  /**
  * Renders labels for static lines
  * @returns {TemplateResult} Lit template result
  */
  renderStaticLabels() {
    if (!this.config.show.static_value_labels) {
      return html``;
    }

    const graphHeight = this.getGraphHeight();
    if (!isNumeric(graphHeight) || graphHeight <= 0) {
      return html``;
    }

    const isLeft = this.config.show.static_value_labels === 'left';

    /* eslint-disable indent */
    return html`
      <div class="graph__static_value_labels">
        ${this.config.entities.map((entityConfig, index) => {
          if (!this._isStaticValue[index]
            || entityConfig.show_static_value_label === false
            || this._isBarGraph[index]) {
            return html``;
          }

          const staticValue = this.config.entities[index].static_value;
          const topPercent = this.getCoordY(
            staticValue,
            this.Graph[index],
            graphHeight,
          );
          if (topPercent === undefined) {
            return html``;
          }

          const offset = this.config.static_value_label_offset; // offset in %

          const color = this.config.entities[index].state_adaptive_color
            ? this.computeColor(staticValue, index)
            : 'var(--primary-text-color)';

          return html`<span
            id="static-label-${index}"
            ?inactive=${this.tooltip.entityIndex !== undefined && this.tooltip.entityIndex !== index
              && !this._isShowStaticInactive[index]}
            style="
              color: ${color};
              top: ${topPercent}%;
              left: ${isLeft ? `${offset}%` : `calc(100% - ${offset}%)`};
            "
          >
            ${this.computeStateWithUom(staticValue, { index })}
          </span>`;
        })}
      </div>
    `;
    /* eslint-enable indent */
  }

  /**
  * Renders a fill mask for a particular entity/static value
  * @returns {SVGTemplateResult} SVG element
  * @param {Array} fill Array of fill for a particular entity/static value
  * @param {number} index Index of an entry in config.entities
  */
  renderSvgFill(fill, index) {
    if (!fill) return;
    const isAnimated = isEntryAnimated(this.config, index);
    const fade = this.config.show.fill === 'fade';
    const init = this.length[index] || this.config.entities[index].show_line === false;
    const isInverted = this._isInverted && this._isInverted[index];
    const opacityTop = isInverted ? '0.15' : '1';
    const opacityBottom = isInverted ? '1' : '0.15';
    const { baselineRatio } = this.Graph[index];
    const gradientStops = baselineRatio === undefined
      ? svg`
          <stop stop-color='white' offset='0%' stop-opacity="${opacityTop}"/>
          <stop stop-color='white' offset='100%' stop-opacity="${opacityBottom}"/>
        `
      : svg`
          <stop stop-color='white' offset='0%' stop-opacity='1'/>
          <stop stop-color='white' offset="${baselineRatio * 100}%" stop-opacity='0.15'/>
          <stop stop-color='white' offset='100%' stop-opacity='1'/>
        `;
    return svg`
      <defs>
        <linearGradient id=${`fill-grad-${this.id}-${index}`} x1="0%" y1="0%" x2="0%" y2="100%">
          ${gradientStops}
        </linearGradient>
        <mask id=${`fill-grad-mask-${this.id}-${index}`}>
          <rect width="100%" height="100%" fill=${`url(#fill-grad-${this.id}-${index})`} />
        </mask>
      </defs>
      <mask id=${`fill-${this.id}-${index}`}>
        <path class='fill'
          type=${this.config.show.fill}
          .id=${index} anim=${isAnimated} ?init=${init}
          style="animation-delay: ${isAnimated ? `${index * 0.5}s` : '0s'}"
          fill='white'
          mask=${fade ? `url(#fill-grad-mask-${this.id}-${index})` : ''}
          d=${this.fill[index]}
        />
      </mask>`;
  }

  /**
  * Renders a line for a particular entity/static value
  * @returns {SVGTemplateResult} SVG element
  * @param {Array} line Array of lines for a particular entity/static value
  * @param {number} index Index of an entry in config.entities
  */
  renderSvgLine(line, index) {
    if (!line) return;
    const isAnimated = isEntryAnimated(this.config, index);
    // line_style is ignored if animate=true
    const strokeDashArray = (isAnimated
      ? this.length[index]
      : this.config.entities[index].line_style || this.config.line_style)
      || 'none';
    const strokeDashOffset = isAnimated
      ? this.length[index] || 'none'
      : 'none';
    const lineWidth = getFirstDefinedItem(
      this.config.entities[index].line_width,
      this.config.line_width,
    );
    const path = svg`
      <path
        class='line'
        .id=${index}
        anim=${isAnimated} ?init=${this.length[index]}
        style="animation-delay: ${isAnimated ? `${index * 0.5}s` : '0s'}"
        fill='none'
        stroke-dasharray=${strokeDashArray} stroke-dashoffset=${strokeDashOffset}
        stroke=${'white'}
        stroke-width=${lineWidth}
        vector-effect="non-scaling-stroke"
        d=${this.line[index]}
      />`;
    return svg`
      <mask id=${`line-${this.id}-${index}`}>
        ${path}
      </mask>
    `;
  }

  /**
  * Renders a line point for a particular entity/static value
  * @returns {SVGTemplateResult} SVG element
  * @param {Array} point Point for a particular entity/static value
  * @param {number} index Index of an entry in config.entities
  * @param {number} radius Previously calculated radius of a point
  */
  renderSvgPoint(point, index, radius) {
    const color = this.gradient[index]
      ? this.computeColor(point[V], index)
      : 'inherit';
    return svg`
      <g
        class='line--point'
        ?inactive=${this.tooltip.bucketIndex !== point[3]}
        @mouseover=${() => this.setTooltip(index, point[3], point[V])}
        @mouseout=${() => (this.tooltip = {})}
      >
        <line
          class='line--point--border'
          vector-effect="non-scaling-stroke"
          x1=${point[X]} y1=${point[Y]} x2=${point[X]} y2=${point[Y]}
          stroke-width=${radius * 2}
          stroke=${color}
        />
        <line
          class='line--point--fill'
          vector-effect="non-scaling-stroke"
          x1=${point[X]} y1=${point[Y]} x2=${point[X]} y2=${point[Y]}
          stroke-width=${radius}
        />
      </g>
    `;
  }

  /**
  * Renders points for a particular entity/static value
  * @returns {SVGTemplateResult} SVG element
  * @param {Array} points Array of points for a particular entity/static value
  * @param {number} index Index of an entry in config.entities
  */
  renderSvgPoints(points, index) {
    if (!points) return;
    const state = this.entity[index] !== undefined
      ? this.entity[index].state
      : this._isStaticValue[index]
        ? this.config.entities[index].static_value
        : undefined;
    const color = this.computeColor(state, index);
    const inactive = this.tooltip.entityIndex !== undefined
      && this.tooltip.entityIndex !== index
      && !(this._isBarGraph[this.tooltip.entityIndex] && this.tooltip.bucketIndex !== -1)
      && !this._isShowStaticInactive[index];
    const isAnimated = isEntryAnimated(this.config, index);

    // coefficent 1.25 is used to achieve
    // same geometry which was used before v.0.14
    // with "circle" SVG command
    const radius = getFirstDefinedItem(
      this.config.entities[index].line_width,
      this.config.line_width,
    ) * 1.25;

    return svg`
      <g class='line--points'
        ?tooltip=${this.tooltip.entityIndex === index}
        ?inactive=${inactive}
        ?init=${this.length[index]}
        anim=${isAnimated && this.config.show.points !== 'hover'}
        style="animation-delay: ${isAnimated ? `${index * 0.5 + 0.5}s` : '0s'}"
        stroke=${color}
      >
        ${points.map(point => this.renderSvgPoint(point, index, radius))}
      </g>`;
  }

  renderSvgGradient(gradients) {
    if (!gradients) return;
    const items = gradients.map((gradient, i) => {
      if (!gradient) return;
      return svg`
        <linearGradient id=${`grad-${this.id}-${i}`} gradientTransform="rotate(90)">
          ${gradient.map(stop => svg`
            <stop stop-color=${stop.color} offset=${`${stop.offset}%`} />
          `)}
        </linearGradient>`;
    });
    return svg`${items}`;
  }

  /**
  * Renders a background rectangle for a particular entity/static value
  * @returns {SVGTemplateResult} SVG element
  * @param {Array} line Array of lines for a particular entity/static value
  * @param {number} index Index of an entry in config.entities
  */
  renderSvgLineRect(line, index) {
    if (!line) return;
    const state = this.entity[index] !== undefined
      ? this.entity[index].state
      : this._isStaticValue[index]
        ? this.config.entities[index].static_value
        : undefined;
    const fill = this.gradient[index]
      ? `url(#grad-${this.id}-${index})`
      : this.computeColor(state, index);
    const inactive = this.tooltip.entityIndex !== undefined
      && this.tooltip.entityIndex !== index
      && !(this._isBarGraph[this.tooltip.entityIndex] && this.tooltip.bucketIndex !== -1)
      && !this._isShowStaticInactive[index];
    return svg`
      <rect class='line--rect'
        ?inactive=${inactive}
        id=${`rect-${this.id}-${index}`}
        fill=${fill} height="100%" width="100%"
        mask=${`url(#line-${this.id}-${index})`}
      />`;
  }

  /**
  * Renders a background fill rectangle for a particular entity/static value
  * @returns {SVGTemplateResult} SVG element
  * @param {Array} fill Array of fill for a particular entity/static value
  * @param {number} index Index of an entry in config.entities
  */
  renderSvgFillRect(fill, index) {
    if (!fill) return;
    const state = this.entity[index] !== undefined
      ? this.entity[index].state
      : this._isStaticValue[index]
        ? this.config.entities[index].static_value
        : undefined;
    const svgFill = this.gradient[index]
      ? `url(#grad-${this.id}-${index})`
      : this.computeColor(state, index);
    const inactive = this.tooltip.entityIndex !== undefined
      && this.tooltip.entityIndex !== index
      && !(this._isBarGraph[this.tooltip.entityIndex] && this.tooltip.bucketIndex !== -1)
      && !this._isShowStaticInactive[index];
    return svg`
      <rect class='fill--rect'
        ?inactive=${inactive}
        id=${`fill-rect-${this.id}-${index}`}
        fill=${svgFill} height="100%" width="100%"
        mask=${`url(#fill-${this.id}-${index})`}
      />`;
  }

  /**
  * Renders bars for a particular entity/static value
  * @returns {SVGTemplateResult} SVG element
  * @param {Array} bars Array of bars for a particular entity/static value
  * @param {number} index Index of an entry in config.entities
  */
  renderSvgBars(bars, index) {
    if (!bars || !bars.items) return;
    const isAnimated = isEntryAnimated(this.config, index);
    const { width: barWidth, items } = this.bar[index]; // bars
    const { baselineY } = this.Graph[index];

    // use a semi-transparent border in case of "bar_spacing: 0"
    const isZeroSpacing = this.config.bar_spacing === 0;
    const strokeColor = isZeroSpacing
      ? 'var(--card-background-color, white)'
      : 'none';
    const strokeWidth = isZeroSpacing
      ? 'var(--mcg-bar-seam-width, 0.5px)'
      : '0px';
    let barStyle = isAnimated ? `transform-origin: 50% ${baselineY}px; ` : '';
    barStyle += 'paint-order: fill stroke; ';
    barStyle += `stroke: ${strokeColor}; `;
    barStyle += `stroke-width: ${strokeWidth}; `;
    barStyle += 'stroke-opacity: var(--mcg-bar-seam-opacity, 0.3);';

    const renderedItems = items.map((bar, i) => {
      const color = this.computeColor(bar.value, index);
      return svg`
        <rect class='bar' x=${bar.x} y=${bar.y}
          height=${bar.height} width=${barWidth} fill=${color}
          vector-effect="non-scaling-stroke"
          style=${barStyle}
          @mouseover=${() => this.setTooltip(index, i, bar.value)}
          @mouseout=${() => (this.tooltip = {})}>
        </rect>`;
    });
    const inactive = this.tooltip.entityIndex !== undefined
      && this.tooltip.entityIndex !== index
      && !(this._isBarGraph[this.tooltip.entityIndex] && this.tooltip.bucketIndex !== -1)
      && !this._isShowStaticInactive[index];
    return svg`
      <g
        class='bars'
        ?anim=${isAnimated}
        ?inactive=${inactive}
      >${renderedItems}</g>`;
  }

  /** Returns a rendered SVG part (fill, line, bars, points)
  * in a direct or a reversed order
  * @returns {SVGTemplateResult[]} SVG part
  * @param {any[]} data Array of data to render an SVG part
  * @param {Function} renderFunc Function to render an SVG part
  * @param {boolean} reversed True if a reversed order
  */
  renderSvgPart(data, renderFunc, reversed) {
    const renderFuncBound = renderFunc.bind(this);
    const len = data.length;
    const result = new Array(len);
    if (reversed) {
      for (let index = len - 1; index >= 0; index -= 1) {
        result[len - 1 - index] = renderFuncBound(data[index], index);
      }
    } else {
      for (let index = 0; index < len; index += 1) {
        result[index] = renderFuncBound(data[index], index);
      }
    }
    return result;
  }

  /** Returns all rendered SVG parts (fill, line, bars, points)
  * @returns {SVGTemplateResult} SVG element
  */
  renderSvg() {
    const height = this.getGraphHeight();
    const { show } = this.config;
    const reversed = show.graph_order === 'reversed';
    return svg`
      <svg width='100%' height=${height !== 0 ? '100%' : 0} viewBox='0 0 500 ${height}'
        preserveAspectRatio="xMidYMin meet"
        @click=${e => e.stopPropagation()}>
        <g>
          <defs>
            ${this.renderSvgGradient(this.gradient)}
          </defs>
          ${this.renderSvgPart(this.fill, this.renderSvgFill, reversed)}
          ${this.renderSvgPart(this.fill, this.renderSvgFillRect, reversed)}
          ${this.renderSvgPart(this.bar, this.renderSvgBars, this.config.bar_spacing === -1 && reversed)}
          ${this.renderSvgPart(this.line, this.renderSvgLine, reversed)}
          ${this.renderSvgPart(this.line, this.renderSvgLineRect, reversed)}
        </g>
        ${this.renderSvgPart(this.points, this.renderSvgPoints, reversed)}
      </svg>`;
  }

  /** Set a tooltip - an object used to display
   * either a current value or a value for a selected point/bar
  * @param {number} entityIndex Index of an entry in config.entities
  * @param {number} bucketIndex Index of a point/bar
  * @param {any} value Value
  * @param {string|null} label Optional label
  * @returns {void}
  */
  setTooltip(entityIndex, bucketIndex, value, label = null) {
    let start;
    let end;
    let count;

    // ignore when bucketIndex = -1
    if (bucketIndex >= 0) {
      const {
        group_by,
        points_per_hour,
        hours_to_show,
      } = this.config;

      const isBar = this._isBarGraph[entityIndex];

      // time units in milliseconds in an interval
      const interval = getMilli(1 / points_per_hour);
      // number of intervals in the defined timespan
      const nIntervals = Math.ceil(hours_to_show * points_per_hour);
      // number of buckets in the defined timespan
      const nBuckets = isBar
        ? nIntervals
        : nIntervals + 1; // including the 1st point on a left boundary

      // bucketIndex is 0 (oldest) to nBuckets-1 (most recent ~= now)
      // count - number of intervals from "now" to end of the timespan
      // count is 0 (the last point) to nBuckets-1 (oldest)
      // "now" - time of a processed point
      count = (nBuckets - 1) - bucketIndex;

      // offset end by a minute, if grouped by, e.g., date or hour
      const oneMinute = group_by !== 'interval' ? 60000 : 0;

      const now = this.getIntervalEndDate();
      // current time (not mutated)
      // needed to show a time with a yesterday's date if hours_to_show>=24
      const nowPersistent = new Date(now.getTime());

      now.setMilliseconds(now.getMilliseconds() - oneMinute - interval * count);
      end = formatDateTime(
        now,
        this.config,
        this.datetimeFormatFromCfgParsed,
        this._datetimeFormatDateOptions,
        this._datetimeFormatTimeOptions,
        this._hass,
        nowPersistent,
      );

      const smoothingType = this._graphSmoothing[entityIndex];
      const isFirstPointAnInterval = isBar || smoothingType === true;

      // note that for a "2-points" smoothed line graph - bucketIndex is always >0
      if (bucketIndex > 0 || isFirstPointAnInterval) {
        now.setMilliseconds(now.getMilliseconds() + oneMinute - interval);
        start = formatDateTime(
          now,
          this.config,
          this.datetimeFormatFromCfgParsed,
          this._datetimeFormatDateOptions,
          this._datetimeFormatTimeOptions,
          this._hass,
          nowPersistent,
        );
      }
    }

    this.tooltip = {
      value,
      count,
      entityIndex,
      time: [start, end],
      bucketIndex,
      label,
    };
  }

  /** Check if an Y-axis label permitted for display
  * @param {string} axis 'primary' or 'secondary'
  * @param {string} label 'min', 'max' or 'zero'
  * @returns {boolean} True if the label is permitted, false otherwise
  */
  getAxisLabelPermitted(axis, label) {
    const isSecondary = axis === 'secondary';
    const axisConfig = this.config.y_axis && isSecondary
      ? this.config.y_axis.secondary
      : (this.config.y_axis ? this.config.y_axis.primary : undefined);
    const allowedLabels = (axisConfig && axisConfig.labels) || ['max', 'min'];
    const labelPermitted = allowedLabels.includes(label) || allowedLabels.includes('all');
    return labelPermitted;
  }

  /**
  * Renders primary Y-axis labels
  * @returns {TemplateResult} Lit template result
  */
  renderLabels() {
    if (!this.config.show.labels
        || !this.bound || this.primaryYaxisSeries.length === 0) {
      return html``;
    }
    // check allowed Y-axis labels
    const maxLabelPermitted = this.getAxisLabelPermitted('primary', 'max');
    const minLabelPermitted = this.getAxisLabelPermitted('primary', 'min');
    const inactive = this.tooltip.entityIndex !== undefined
      && this.config.entities[this.tooltip.entityIndex].y_axis === 'secondary'
      && !(this._isBarGraph[this.tooltip.entityIndex] && this.tooltip.bucketIndex !== -1);
    const invert = this.config.y_axis
      && this.config.y_axis.primary
      && this.config.y_axis.primary.invert;

    return html`
      <div
        class="graph__labels --primary flex"
        ?invert=${invert}
        ?inactive=${inactive}
      >
        <span
          class="label--max"
          style="${maxLabelPermitted ? '' : 'visibility: hidden;'}"
        >${this.computeState(this.bound[1], { origin: 'axis_primary' })}</span>
        <span
          class="label--min"
          style="${minLabelPermitted ? '' : 'visibility: hidden;'}"
        >${this.computeState(this.bound[0], { origin: 'axis_primary' })}</span>
        ${this.renderLabelZero('primary')}
      </div>
    `;
  }

  /**
  * Renders secondary Y-axis labels
  * @returns {TemplateResult} Lit template result
  */
  renderLabelsSecondary() {
    if (!this.config.show.labels_secondary
        || !this.boundSecondary || this.secondaryYaxisSeries.length === 0) {
      return html``;
    }
    // check allowed Y-axis labels
    const maxLabelPermitted = this.getAxisLabelPermitted('secondary', 'max');
    const minLabelPermitted = this.getAxisLabelPermitted('secondary', 'min');
    const inactive = this.tooltip.entityIndex !== undefined
      && this.config.entities[this.tooltip.entityIndex].y_axis !== 'secondary'
      && !(this._isBarGraph[this.tooltip.entityIndex] && this.tooltip.bucketIndex !== -1);
    const invert = this.config.y_axis
      && this.config.y_axis.secondary
      && this.config.y_axis.secondary.invert;

    return html`
      <div
        class="graph__labels --secondary flex"
        ?invert=${invert}
        ?inactive=${inactive}
      >
        <span
          class="label--max"
          style="${maxLabelPermitted ? '' : 'visibility: hidden;'}"
        >${this.computeState(this.boundSecondary[1], { origin: 'axis_secondary' })}</span>
        <span
          class="label--min"
          style="${minLabelPermitted ? '' : 'visibility: hidden;'}"
        >${this.computeState(this.boundSecondary[0], { origin: 'axis_secondary' })}</span>
        ${this.renderLabelZero('secondary')}
      </div>
    `;
  }

  /**
  * Renders zero Y-axis label
  * @param {string} axis 'primary' or 'secondary'
  * @returns {TemplateResult} Lit template result
  */
  renderLabelZero(axis) {
    // check allowed Y-axis labels
    if (!this.getAxisLabelPermitted(axis, 'zero')) {
      // zero label is not permitted
      return html``;
    }

    // find 1st index of an entity associated with the processed Y-axis
    const index = this.config.entities.findIndex((entityConfig) => {
      if ((this.config.show.graph === false)
        || entityConfig.show_graph === false) return false;
      const entityAxis = entityConfig.y_axis === 'secondary'
        ? 'secondary'
        : 'primary';
      return entityAxis === axis;
    });

    if (!this.Graph || !this.Graph[index]) {
      // Graph object not created
      return html``;
    }

    const bounds = axis === 'secondary'
      ? this.boundSecondary
      : this.bound;
    if (!bounds || bounds[0] > 0 || bounds[1] < 0) {
      // do not show a zero label if max & min have same sign
      return html``;
    }

    const graphHeight = this.config.height;
    if (!isNumeric(graphHeight) || graphHeight <= 0) {
      // graph container not ready
      return html``;
    }
    const zeroValue = 0;
    // get Y coord in SVG space
    const topPercent = this.getCoordY(
      zeroValue,
      this.Graph[index],
      graphHeight,
    );
    if (topPercent === undefined) {
      return html``;
    }

    return html`
      <span
        class="label--custom"
        style="top: ${topPercent}%;"
      >0</span>`;
  }

  /**
  * Renders extrema & average info
  * @returns {TemplateResult} Lit template result
  */
  renderInfo() {
    const {
      extrema,
      average,
      info_hide_unit: hideUnit,
    } = this.config.show;
    const location = (extrema === 'below' || average === 'below') ? 'below' : 'above';
    // index "0" is passed into computeStateWithUom() since "info" is shown for the 1st entry
    /* eslint-disable indent */
    return this.abs.length > 0 ? html`
      <div class="info flex" loc=${location}>
        ${this.abs.map(entry => html`
          <div class="info__item">
            <span class="info__item__type">${entry.type}</span>
            <span class="info__item__value">
              ${this.computeStateWithUom(entry.state, { index: 0, origin: 'info' }, hideUnit)}
            </span>
            <span class="info__item__time">
              ${entry.type !== 'avg'
                ? formatDateTime(
                    new Date(entry.last_changed),
                    this.config,
                    this.datetimeFormatFromCfgParsed,
                    this._datetimeFormatDateOptions,
                    this._datetimeFormatTimeOptions,
                    this._hass,
                  )
                : ''}
            </span>
          </div>
        `)}
      </div>
    ` : html``;
    /* eslint-enable indent */
  }

  handlePopup(e, entity) { // entity - could be a stateObj or an entity_id
    if (this.config.tap_action === 'more-info' && !entity) {
      return;
    }
    e.stopPropagation();
    handleClick(
      this,
      this._hass,
      this.config,
      this.config.tap_action,
      entity && entity.entity_id || entity,
    );
  }

  get visibleEntities() {
    if (this._visibleEntitiesCache === undefined) {
      this._visibleEntitiesCache = this.config.entities
        .filter(entityConfig => entityConfig.show_graph !== false);
    }
    return this._visibleEntitiesCache;
  }

  get visibleBarEntities() {
    if (this._visibleBarEntitiesCache === undefined) {
      this._visibleBarEntitiesCache = this.config.entities
        .filter((_, index) => this._isBarGraph[index]);
    }
    return this._visibleBarEntitiesCache;
  }

  get primaryYaxisEntities() {
    if (this._primaryYaxisEntitiesCache === undefined) {
      this._primaryYaxisEntitiesCache = this.visibleEntities
        .filter(entityConfig => entityConfig.y_axis === undefined || entityConfig.y_axis === 'primary');
    }
    return this._primaryYaxisEntitiesCache;
  }

  get secondaryYaxisEntities() {
    if (this._secondaryYaxisEntitiesCache === undefined) {
      this._secondaryYaxisEntitiesCache = this.visibleEntities
        .filter(entityConfig => entityConfig.y_axis === 'secondary');
    }
    return this._secondaryYaxisEntitiesCache;
  }

  get visibleLegends() {
    if (this._visibleLegendsCache === undefined) {
      this._visibleLegendsCache = this.visibleEntities
        .filter(entityConfig => entityConfig.show_legend !== false);
    }
    return this._visibleLegendsCache;
  }

  get primaryYaxisSeries() {
    return this.primaryYaxisEntities.map(entityConfig => this.Graph[entityConfig.index]);
  }

  get secondaryYaxisSeries() {
    return this.secondaryYaxisEntities.map(entityConfig => this.Graph[entityConfig.index]);
  }

  /**
  * Returns a color for an entity/static value
  * accounting `color_thresholds`, global `line_color` & individual `color` settings
  * @returns Color
  * @param {string | number} inState Value of a state/attribute or a static_value
  * @param {number} index Index of an entry in config.entities
  */
  computeColor(inState, index) {
    const { line_color } = this.config;
    const defaultColor = line_color[index] || line_color[0];

    if (inState === undefined) {
      return this.config.entities[index].color
        || defaultColor;
    }

    const color_thresholds = this.config.entities[index].color_thresholds
      || this.config.color_thresholds;
    const state = Number(inState) || 0;
    let intColor;
    if (color_thresholds.length > 0) {
      const { color } = color_thresholds.find(ele => ele.value <= state)
        || color_thresholds.at(-1);
      intColor = color;
      const indexThreshold = color_thresholds.findIndex(ele => ele.value <= state);
      if (indexThreshold !== -1) {
        const c1 = color_thresholds[indexThreshold];
        const c2 = color_thresholds[indexThreshold - 1];
        if (c2) {
          const factor = (c2.value - state) / (c2.value - c1.value);
          intColor = interpolateRGB(c2.color, c1.color, factor);
        } else {
          // state is equal to or above the last stop point
          intColor = color_thresholds[0].color;
        }
      } else {
        // state is below the first stop point
        intColor = color_thresholds[color_thresholds.length - 1].color;
      }
    }

    return this.config.entities[index].color
      || intColor
      || defaultColor;
  }

  /**
  * Returns a name of an entity/static value accounting a `name` option
  * @returns {string} Name of an entity/static value
  * @param {number} index Index of an entry in config.entities
  */
  computeName(index) {
    const entityConfig = this.config.entities[index];
    // use a possibly defined "name" option
    const name = entityConfig && entityConfig.name;

    // resolve the "name" option against the entity's registry context
    const stateObj = this.entity && this.entity[index];
    if (stateObj) {
      // process entity
      return computeEntityName(this._hass, stateObj, name) || stateObj.entity_id;
    }

    // process static value
    // a static value has no entity, so only a plain "name" option applies
    if (name !== undefined && name !== null && typeof name !== 'object') {
      return String(name);
    }
    // use a fixed label for a static value
    return this._isStaticValue[index] ? 'Static' : '';
  }

  /**
  * Returns a unit
  * @returns {string} Unit
  * @param {number} index Index of an entry in config.entities
  * @param {number|string} inState Value of a state/attribute,
  * only used to process a preserved unit for a currently unavailable entity
  */
  computeUom(index, inState = undefined) {
    const entityUnit = this.config.entities[index].unit;
    const cardUnit = this.config.unit;
    let unit;

    if (!this.entity[index] && this._isStaticValue[index]) {
      // processing static_value
      if (entityUnit !== undefined) {
        unit = entityUnit;
      } else if (cardUnit !== undefined) {
        unit = cardUnit;
      }
      return (unit || '');
    } else {
      // processing entity
      const entityId = this.entity[index].entity_id;
      const stateObj = this._hass.states[entityId];
      if (!stateObj || isUnavailableState(stateObj.state)) {
        // processing unavailable state
        if (inState !== undefined && !isUnavailableState(inState)) {
          // we need to get a unit for a historical non-unavailable entity
          if (this._preservedUom[index] !== undefined) {
            // use a preserved unit
            unit = this._preservedUom[index];
          } else {
            // try using a unit from config & attributes
            unit = this.config.entities[index].unit
              || this.config.unit
              || stateObj && stateObj.attributes.unit_of_measurement
              || '';
          }
        } else {
          unit = '';
        }
        return unit;
      } else {
        // processing normal state
        if (entityUnit !== undefined) {
          unit = entityUnit;
        } else if (cardUnit !== undefined) {
          unit = cardUnit;
        } else {
          // retrieving a native unit
          const { attribute } = this.config.entities[index];
          if (!attribute || !this.isObjectAttr(attribute)) {
            // any cases except an object attribute
            let parts;
            if (attribute) {
              parts = this._hass.formatEntityAttributeValueToParts(
                stateObj,
                attribute,
              );
            } else {
              parts = this._hass.formatEntityStateToParts(
                stateObj,
              );
            }
            const unitPart = parts.find(part => part.type === 'unit');
            unit = unitPart && unitPart.value;
          } else {
            // object attribute - considered as unitless
            unit = '';
          }
        }
        // preserve a computed unit
        if (this._preservedUom[index] === undefined) {
          this._preservedUom[index] = unit || '';
        }
        return (unit || '');
      }
    }
  }

  /**
  * Returns a mapped string/number value for a state/attribute or a static_value
  * @returns {{hideUnit: (boolean|undefined), result: (string|undefined)}
  * } Object containing mapping results
  * @param {object} stateMapConfig state_map mapping array
  * @param {number|string} inState Value of a state/attribute ("unformatted") or a static_value
  * @param {{index?: number, origin?: string}} context Context of call
  * (only needed to process a `raw` token)
  */
  _mapState(stateMapConfig, inState, context) {
    const stateMapArray = stateMapConfig.map;
    const keepValues = stateMapConfig.keep_values;

    const globalHideUnit = stateMapConfig.hide_unit;
    const globalLabel = stateMapConfig.label;

    let hideUnit;
    let result;

    if (stateMapArray.length > 0) {
      let stateMap;
      if (!keepValues) {
        // strict mode - state_map presumably contains all possible values
        if (isNumeric(inState, true)) {
          // float value must be converted to a positive integer
          let roundedValue = Math.round(Number(inState));
          roundedValue = Math.max(0, roundedValue);
          stateMap = stateMapArray[roundedValue];
        } else {
          stateMap = stateMapArray.find(state => state.value === inState);
        }

        // note: no usual need to map the "unavailable" word
        if (!stateMap && !isUnavailableState(inState)) {
          log(`value [${inState}] not found in state_map: `
            + `[${getStringifiedValue(stateMapArray)}]`); // ?? { isError: false }
        }
      } else {
        // relaxed mode - state_map presumably contains particular values to be "re-labeled"
        const isCurrentNumeric = isNumeric(inState, true);
        const currentValue = isCurrentNumeric ? Number(inState) : NaN;
        stateMap = stateMapArray.find((state) => {
          if (isCurrentNumeric) {
            // try to find using min/max
            if (state.min !== undefined && state.max !== undefined) {
              // min - bound included, max - bound excluded
              return currentValue >= state.min && currentValue < state.max;
            }
            // try to find using value & tolerance
            if (isNumeric(state.value, true)) {
              const numValue = Number(state.value);
              const tolerance = state.tolerance || 0;
              // both bounds are included
              const delta = Math.abs(currentValue - numValue);
              const roundedDelta = Math.round(delta * 1e12) / 1e12; // drop tiny fraction digits
              return roundedDelta <= tolerance;
            }
            return false; // not found
          }
          return state.value === String(inState);
        });
      }

      if (stateMap) {
        const useHideUnit = stateMap.hide_unit !== undefined
          ? stateMap.hide_unit
          : globalHideUnit;
        if (useHideUnit !== undefined) {
          hideUnit = !!useHideUnit;
        }
        const origin = context && context.origin;
        if (['axis_primary', 'axis_secondary'].includes(origin)) {
          hideUnit = true;
        }

        let useLabel = stateMap.label;
        if (useLabel === undefined) {
          // generate automatically
          useLabel = (typeof globalLabel === 'string')
            ? globalLabel
            : undefined;
        }
        if (useLabel !== undefined) {
          // could be a template - check if tokens are present
          const hasRaw = useLabel.includes('${raw');
          const hasValue = useLabel.includes('${value');
          const hasTolerance = useLabel.includes('${tolerance');
          const hasMin = useLabel.includes('${min');
          const hasMax = useLabel.includes('${max');
          const templateContext = {
            raw: hasRaw && keepValues === true
              ? this._processState(inState, context)
              : '', // always '' for keepValues === false
            value: hasValue && stateMap.value !== undefined
              ? stateMap.value
              : '',
            tolerance: hasTolerance && keepValues === true
              ? stateMap.tolerance !== undefined
                ? String(stateMap.tolerance)
                : stateMap.value !== undefined
                  ? '0'
                  : ''
              : '', // always '' for keepValues === false
            min: hasMin && stateMap.min !== undefined && keepValues === true
              ? String(stateMap.min)
              : '', // always '' for keepValues === false
            max: hasMax && stateMap.max !== undefined && keepValues === true
              ? String(stateMap.max)
              : '', // always '' for keepValues === false
          };
          result = renderSimpleTemplate(useLabel, templateContext);
        } else {
          result = stateMap.value !== undefined
            ? String(stateMap.value)
            : keepValues === false
              ? undefined
              : `${stateMap.min} .. ${stateMap.max}`; // min/max are defined if value is undefined
        }
      }
    }

    return { hideUnit, result };
  }

  /**
  * Returns a string value for a state/attribute or a static_value:
  * processed using state_map & other conversions
  * @returns {string} value of a state/attribute
  * @param {number|string} inState Value of a state/attribute ("unformatted") or a static_value
  * @param {{index?: number, origin?: string}} context Context of call
  */
  computeState(inState, context) {
    let state = inState;
    const index = context && context.index;
    const origin = context && context.origin;

    // unset just in case
    if (index >= 0) {
      this._mappedHideUnit[index] = undefined;
    }

    if (typeof state === 'object' && state !== null) {
      // safely bypass complex data
      state = undefined;
    }

    if (origin !== 'info') {
      // process a possible state_map
      let stateMapConfig;
      if (index >= 0) {
        // process entity/static value
        stateMapConfig = this._entityStateMap[index];
      } else {
        // process Y-axes
        const axis = origin === 'axis_primary'
          ? 'primary'
          : 'secondary';
        stateMapConfig = this._axisStateMap[axis];
      }
      if (stateMapConfig) {
        // either process a mapping for entity/static value
        // or process an allowed mapping for Y-axis label
        const { result, hideUnit } = this._mapState(stateMapConfig, state, context);
        if (hideUnit !== undefined && index >= 0) {
          this._mappedHideUnit[index] = hideUnit;
        }
        if (result !== undefined) {
          return result;
        }
      }
    }
    // proceed with default processing
    return this._processState(state, context);
  }

  /**
  * Returns a 'decimals' settings for an entity/static value
  * @param {{index?: number, origin?: string}} context Context of call
  */
  _getDecimals(context) {
    const index = context && context.index;
    const origin = context && context.origin;
    let dec;
    const globalDecimals = this.config.decimals;
    const configYaxis = this.config.y_axis;
    // console.log('config', this.config);
    // console.log('globalDecimals',globalDecimals);
    // console.log('configYaxis',configYaxis);
    // console.log('index',index);
    if (origin === 'axis_primary') {
      // for a primary Y-axis
      const primaryDecimals = configYaxis
        && configYaxis.primary
        && configYaxis.primary.decimals;
      dec = primaryDecimals !== undefined
        ? primaryDecimals
        : globalDecimals;
    } else if (origin === 'axis_secondary') {
      // for a secondary Y-axis
      const secondaryDecimals = configYaxis
        && configYaxis.secondary
        && configYaxis.secondary.decimals;
      dec = secondaryDecimals !== undefined
        ? secondaryDecimals
        : globalDecimals;
    } else if (index >= 0) {
      // for a state or attribute value
      const entityConfig = this.config.entities[index];
      // console.log('entityConfig',entityConfig);
      dec = entityConfig && entityConfig.decimals !== undefined
        ? entityConfig.decimals
        : globalDecimals;
    }
    return dec;
  }

  /**
  * Returns a string value for a state/attribute or a static_value:
  * processed using value_factor convert,
  * localized, following locale settings,
  * (for entities:) accounting possible individual accuracy settings & possible "decimals" options
  * @returns {string} Formatted value of a state/attribute
  * @param {number|string} inState Value of a state/attribute ("unformatted") or a static_value
  * @param {{index?: number, origin?: string}} context Context of call
  */
  _processState(inState, context) {
    let state = inState;
    const index = context && context.index;
    const origin = context && context.origin;

    // cases like "complex data", "data not ready"
    if (state === undefined || state === null || state === '') {
      return formatNumber(NaN, this._hass.locale);
    }

    if (isUnavailableState(state)) {
      // as is
    } else if (typeof state === 'string') {
      // attempt to fix an unexpected number format
      state = parseFloat(state.replace(/,/g, '.'));
    } else {
      // as is presented as a number
      state = Number(state);
    }

    // handle possible NaN values from a history & after failed mapping
    if (Number.isNaN(state)) {
      return formatNumber(NaN, this._hass.locale);
    }

    const factor = origin === 'axis_primary'
      ? this._axisFactors && this._axisFactors.primary
      : origin === 'axis_secondary'
        ? this._axisFactors && this._axisFactors.secondary
        : index >= 0
          ? this._entityFactors && this._entityFactors[index]
          : undefined;
    // safely process with a factor
    state = Number.isNaN(Number(state)) || factor === undefined
      ? state
      : state * factor;

    // attempting to get "decimals" settings
    const dec = this._getDecimals(context);

    if (dec === undefined || Number.isNaN(Number(dec)) || Number.isNaN(Number(state))) {
      // no valid "decimals" settings defined,
      // or a state is not numerical (like 'unavailable') ->
      // use a default accuracy
      if (index >= 0 && !this._isStaticValue[index]) {
        // formatting a state or attribute of an entity
        const entityId = this.config.entities[index].entity;
        const { attribute } = this.config.entities[index];
        const stateObj = this._hass.states[entityId];

        // additional check before calling API
        if (!stateObj) {
          // process unknown
          return formatNumber(
            state,
            this._hass.locale,
          );
        }

        if (attribute && !this.isObjectAttr(attribute)) {
          // formatting not-object attribute
          const attrParts = this._hass.formatEntityAttributeValueToParts(
            stateObj,
            attribute,
            state,
          );
          const partValue = attrParts.find(part => part.type === 'value');
          const value = partValue && partValue.value;
          return value;
        } else if (attribute && this.isObjectAttr(attribute)) {
          // formatting object attribute - similar to Y-axis labels
          return formatNumber(
            state,
            this._hass.locale,
          );
        } else {
          // formatting state
          const stateParts = this._hass.formatEntityStateToParts(
            stateObj,
            state,
          );
          const partValue = stateParts.find(part => part.type === 'value');
          const value = partValue && partValue.value;
          return value;
        }
      } else {
        // formatting Y-axis (primary, secondary) labels or a static_value
        // use a default hard-coded accuracy
        return formatNumber(
          state,
          this._hass.locale,
        );
      }
    }

    // use an accuracy defined by "dec" variable
    return formatNumber(
      state,
      this._hass.locale,
      { minimumFractionDigits: dec, maximumFractionDigits: dec },
    );
  }

  /**
  * Returns settings defining an order of a state/attribute value presentation;
  * fallback to default settings in case of a static_value
  * @returns {object}
  * directOrder - true: "value literal unit", false: "unit literal value";
  *
  * delimiter - an optional literal separator between value & unit
  * @param index Index of an entry in config.entities
  * @param {number|string} inState Value of a state/attribute,
  * only used to process a preserved unit for a currently unavailable entity
  */
  computeStateOrder(index, inState = undefined) {
    const entityId = this.config.entities[index].entity;
    const { attribute } = this.config.entities[index];
    if (!entityId && this._isStaticValue[index]) {
      // processing static_value
      return { directOrder: true, delimiter: '' };
    } else if (!attribute || !this.isObjectAttr(attribute)) {
      // processing entity, any cases except an object attribute
      const stateObj = this._hass.states[entityId];
      if (!stateObj || isUnavailableState(stateObj.state)) {
        // processing unavailable state
        if (inState !== undefined && !isUnavailableState(inState)) {
          // we need to get an order for a historical non-unavailable entity
          if (this._preservedOrder[index] !== undefined) {
            // use a preserved order
            return this._preservedOrder[index];
          } else {
            // presuming an order from config & attributes
            const unit = this.config.entities[index].unit
              || this.config.unit
              || stateObj && stateObj.attributes.unit_of_measurement;
            const delimiter = unit
              ? unit === '%' && blankBeforePercent(this._hass.locale) === ''
                ? '' : NBSP
              : '';
            return {
              directOrder: true,
              delimiter,
            };
          }
        } else {
          return { directOrder: true, delimiter: '' };
        }
      } else {
        // processing normal state
        let parts;
        if (attribute) {
          parts = this._hass.formatEntityAttributeValueToParts(
            stateObj,
            attribute,
          );
        } else {
          parts = this._hass.formatEntityStateToParts(stateObj);
        }
        const indexUnit = parts.findIndex(part => part.type === 'unit');
        const indexValue = parts.findIndex(part => part.type === 'value');
        const directOrder = indexUnit === -1 || indexUnit > indexValue;
        const delimiterPart = parts.find(part => part.type === 'literal');
        const delimiter = delimiterPart && delimiterPart.value || '';
        // preserve a computed order
        if (this._preservedOrder[index] === undefined) {
          this._preservedOrder[index] = { directOrder, delimiter };
        }
        return { directOrder, delimiter };
      }
    } else {
      // processing entity, object attribute
      return { directOrder: true, delimiter: NBSP };
    }
  }

  /**
  * Returns a string state/attribute value or static_value presentation
  * @returns {string} State/attribute value or static_value presentation
  * @param {number|string} inState Value of a state/attribute/static_value
  * @param {{index?: number, origin?: string}} context Context of call
  * @param {boolean} [hideUnit] Do not show a unit for a value
  */
  computeStateWithUom(inState, context, hideUnit) {
    const index = context && context.index;

    // get a state/attribute value or a static_value
    const state = this.computeState(inState, context);

    // get a unit
    // account a possible state_map.map.hide_unit option
    const unit = hideUnit || this._mappedHideUnit[index]
      ? ''
      : this.computeUom(index, inState);

    // get native order & delimiter
    const { directOrder, delimiter: nativeDelimiter } = this.computeStateOrder(index, inState);

    let delimiter;
    if (unit === '') {
      delimiter = '';
    } else if (directOrder
      && !nativeDelimiter
      && (this.config.unit || this.config.entities[index].unit)
      && (unit !== '%'
        || blankBeforePercent(this._hass.locale) === NBSP)) {
      // add a delimiter for a user-defined unit (except for "%" for some locales)
      delimiter = NBSP;
    } else {
      delimiter = nativeDelimiter;
    }

    // compose a string
    const composed = directOrder
      ? `${state}${delimiter}${unit}`
      : `${unit}${delimiter}${state}`;
    return composed;
  }

  updateOnInterval() {
    if (this.stateChanged && !this.updating) {
      this.stateChanged = false;
      this.updateData();
    }
  }

  /**
   * Update line/points/bars/gradient data for a further card's rendering:
   * - initiate fetching a history for every updated entity;
   * - prepare Graph objects;
   * - calculate max/min bounds (accounting bounds from Graph objects);
   * - pass updated max/min bounds back to Graph objects;
   * - compute line/points/bars/gradient data;
   * - initiate a next card's rendering;
   * - schedule a next update (if update_interval is not defined)
   * @returns {void}
   */
  async updateData({ config } = this) {
    this.updating = true;

    const end = this.getIntervalEndDate();
    const start = new Date(end);
    start.setMilliseconds(start.getMilliseconds() - getMilli(config.hours_to_show));

    // fetch histories for all changed entities
    try {
      const promise = this.entity.map((stateObj, i) => this.updateEntity(stateObj, i, start, end));
      await Promise.all(promise);
    } catch (error) {
      log(error);
    }

    if (config.show.graph) {
      this.entity.forEach((stateObj, i) => {
        if (stateObj
          || (!stateObj && this._isStaticValue[i])
        ) {
          // prepare Graph objects:
          // - reduce history arrays;
          // - calc coords[] data;
          // - calc max/min values
          this.Graph[i].update(end);
        }
      });
    }

    // update bounds - analyze max/min values from Graph objects,
    // account user-defined lower/upper_bound values
    this.updateBounds();

    if (config.show.graph) {
      // index of a bar (only used for bars & only increments if a particular graph to be shown)
      let graphPos = 0;
      this.entity.forEach((stateObj, i) => {
        if ((!stateObj && !this._isStaticValue[i])
          || this.Graph[i].coords.length === 0) {
          return;
        }

        // renew max/min values in Graph[i] object
        const bound = config.entities[i].y_axis === 'secondary'
          ? this.boundSecondary
          : this.bound;
        [this.Graph[i].min, this.Graph[i].max] = [bound[0], bound[1]];

        if (this._isBarGraph[i]) {
          // bar graph
          this.bar[i] = this.Graph[i].getBars(graphPos);
          graphPos += 1;
        } else {
          // line graph
          const line = this.Graph[i].getPath();
          if (config.entities[i].show_line !== false) this.line[i] = line;
          if (config.show.fill
            && config.entities[i].show_fill !== false) this.fill[i] = this.Graph[i].getFill(line);
          if (config.show.points && (config.entities[i].show_points !== false)) {
            this.points[i] = this.Graph[i].getPoints();
          }
          if ((config.color_thresholds.length > 0
            || (config.entities[i].color_thresholds
                && config.entities[i].color_thresholds.length > 0))
            && !config.entities[i].color)
            this.gradient[i] = this.Graph[i]
              .computeGradient(config.entities[i].color_thresholds || config.color_thresholds);
        }
      });
      this.line = [...this.line]; // force the card's re-rendering
    }
    this.updating = false;

    // schedule a next update (if update_interval is not defined)
    this.setNextUpdate();
  }

  /**
   * Calculate a boundary
   * @param {'min'|'max'} type Type of boundary
   * @param {Array<Object>} series Array of Graph objects
   * @param {number|undefined} configVal User-defined boundary (clean number)
   * @param {boolean} isSoft True if the boundary is soft, false otherwise
   * @param {number} fallback Default boundary if series is empty
   * @returns {number} Calculated boundary
   */
  getBoundary(type, series, configVal, isSoft, fallback) {
    if (!(type in Math)) {
      const error = `The type "${type}" is not present on the Math object`;
      log(error);
      throw new Error(error);
    }

    if (configVal === undefined) {
      // dynamic boundary depending on values
      // take a max/min value out of ["max/min value of each Graph object"]
      const computed = Math[type](...series.map(ele => ele[type]));
      return isNumeric(computed) ? computed : fallback;
    }
    if (!isSoft) {
      // fixed boundary
      // take a user defined boundary
      return configVal;
    }
    // soft boundary (respecting out of range values)
    // take a max/min value out of ["user-defined boundary", "max/min value of each Graph object"]
    return Math[type](configVal, ...series.map(ele => ele[type]));
  }

  /**
   * Calculate boundaries for a particular Y-axis
   * @param {Array<Object>} series Array of Graph objects
   * associated with a particular Y-axis
   * @param {number|undefined} lowerBound User-defined min boundary (clean number)
   * @param {number|undefined} upperBound User-defined max boundary (clean number)
   * @param {boolean} isSoftLowerBound "Soft" flag for user-defined min boundary
   * @param {boolean} isSoftUpperBound "Soft" flag for user-defined max boundary
   * @param {Array<number>} fallback Default boundaries if series is empty
   * @param {number} minRange Constraint to define a minimal range
   * @returns {Array<number>} Calculated boundaries
   */
  getBoundaries(
    series,
    lowerBound,
    upperBound,
    isSoftLowerBound,
    isSoftUpperBound,
    fallback,
    minRange,
  ) {
    // calculate max/min boundaries
    let boundary = [
      this.getBoundary('min', series, lowerBound, isSoftLowerBound, fallback[0]),
      this.getBoundary('max', series, upperBound, isSoftUpperBound, fallback[1]),
    ];

    // re-calculate boundaries using a defined constraint
    if (minRange) {
      const currentRange = Math.abs(boundary[0] - boundary[1]);
      const diff = parseFloat(minRange) - currentRange;

      if (diff > 0) {
        const weights = [
          lowerBound !== undefined && !isSoftLowerBound || upperBound === undefined
            ? 0
            : 1,
          upperBound !== undefined && !isSoftUpperBound || lowerBound === undefined
            ? 0
            : 1,
        ];
        const sum = weights[0] + weights[1];
        if (sum > 0) {
          boundary = [
            boundary[0] - diff * weights[0] / sum,
            boundary[1] + diff * weights[1] / sum,
          ];
        } else {
          boundary = [
            boundary[0] - diff / 2,
            boundary[1] + diff / 2,
          ];
        }
      }
    }

    return boundary;
  }

  /**
   * Update boundaries for all Y-axes: analyze max/min values from Graph objects,
   * account user-defined lower/upper_bound values
   * @param {object} config Config object
   * @returns {void}
   */
  updateBounds({ config } = this) {
    // function to extract user-defined bounds
    const extract = boundObj => ([
      boundObj ? boundObj.value : undefined,
      boundObj ? boundObj.soft : false,
    ]);
    // user-defined bounds
    const [pLower, pIsSoftLower] = extract(this._axisBoundsParsed[0].lowerBound);
    const [pUpper, pIsSoftUpper] = extract(this._axisBoundsParsed[0].upperBound);
    const [sLower, sIsSoftLower] = extract(this._axisBoundsParsed[1].lowerBound);
    const [sUpper, sIsSoftUpper] = extract(this._axisBoundsParsed[1].upperBound);

    // update bounds for a primary Y-axis
    const primaryAxis = config.y_axis && config.y_axis.primary;
    const {
      min_bound_range: primaryMinBoundRange,
      invert: primaryInverted,
    } = primaryAxis || {};
    this.bound = this.getBoundaries(
      this.primaryYaxisSeries,
      pLower, pUpper,
      pIsSoftLower, pIsSoftUpper,
      this.bound,
      primaryMinBoundRange,
    );

    // update bounds for a secondary Y-axis
    const secondaryAxis = config.y_axis && config.y_axis.secondary;
    const {
      min_bound_range: secondaryMinBoundRange,
      invert: secondaryInverted,
    } = secondaryAxis || {};
    this.boundSecondary = this.getBoundaries(
      this.secondaryYaxisSeries,
      sLower, sUpper,
      sIsSoftLower, sIsSoftUpper,
      this.boundSecondary,
      secondaryMinBoundRange,
    );

    // refactor if zero_position is defined
    const zeroPosition = config.y_axis && config.y_axis.zero_position;
    if (zeroPosition !== undefined && zeroPosition !== null) {
      this.bound = getBoundsForCustomZeroPosition(
        this.bound,
        zeroPosition,
        primaryInverted,
      );
      this.boundSecondary = getBoundsForCustomZeroPosition(
        this.boundSecondary,
        zeroPosition,
        secondaryInverted,
      );
    }
  }

  async getCache(key, compressed) {
    const data = await localForage.getItem(`${key}_${this._md5Config}${(compressed ? '' : '_raw')}`);
    return data ? (compressed ? decompress(data) : data) : null;
  }

  async setCache(key, data, compressed) {
    return compressed
      ? localForage.setItem(`${key}_${this._md5Config}`, compress(data))
      : localForage.setItem(`${key}_${this._md5Config}_raw`, data);
  }

  /**
   * Retrieve history data for an entity/static value
   * @param {object} stateObj stateObj for an entity
   * @param {number} index Index of an entry in config.entities
   * @param {Date} start Start of time interval
   * @param {Date} end End of time interval
   * @returns {void}
   */
  async updateEntity(stateObj, index, start, end) {
    const entityConfig = this.config.entities[index];

    if ((!stateObj && !this._isStaticValue[index])
      // skip static values which are not queued
      || (!stateObj && this._isStaticValue[index] && !this.updateQueue.includes(`static_value-${index}`))
      // skip entities which are not queued
      || (stateObj && !this.updateQueue.includes(`${stateObj.entity_id}-${index}`))
      // do not process a history if no graph is displayed
      || entityConfig.show_graph === false
    ) return;

    if (this._isStaticValue[index]) {
      // process a static value
      const staticValue = entityConfig.static_value;
      // create a fake history
      this.Graph[index].history = [{ state: staticValue }, { state: staticValue }];
      // remove a corresponding entry from a queue for a processed static value
      this.updateQueue = this.updateQueue.filter(entry => entry !== `static_value-${index}`);
      return;
    }

    // process an entity
    // remove a corresponding entry from a queue for a processed entity
    this.updateQueue = this.updateQueue.filter(entry => entry !== `${stateObj.entity_id}-${index}`);

    let stateHistory = [];
    let fetchStart = start;
    let skipInitialState = false;

    // cache is converted with state_map
    let isCacheConverted = false;

    const history = this.config.cache
      ? await this.getCache(`${stateObj.entity_id}_${index}`, this.config.compress)
      : undefined;
    if (history && history.hours_to_show === this.config.hours_to_show) {
      // process a cached history
      stateHistory = history.data;
      isCacheConverted = history.state_map_converted === true;

      let currDataIndex = stateHistory.findIndex(item => new Date(item.last_changed) > start);
      if (currDataIndex !== -1) {
        if (currDataIndex > 0) {
          // include previous item
          currDataIndex -= 1;
          // but change it's last changed time
          stateHistory[currDataIndex].last_changed = start;
        }

        // delete everything before the found point
        stateHistory = stateHistory.slice(currDataIndex);
        // skip initial state when fetching recent/not-cached data
        skipInitialState = true;

        const lastFetched = new Date(history.last_fetched);
        fetchStart = new Date(lastFetched - 1);
      } else {
        // there were no states which could be used in current graph so clearing
        stateHistory = [];
      }
    }

    // fetch recent history
    let fetchedHistory = await this.fetchRecent(
      stateObj.entity_id,
      fetchStart,
      end,
      entityConfig.attribute ? false : skipInitialState,
      !!entityConfig.attribute,
    );

    // just in case
    if (!fetchedHistory || fetchedHistory.length === 0 || fetchedHistory[0].length === 0) {
      fetchedHistory = [[]];
    }

    // check if the latest point corresponds to the current state
    let isLastItemTakenFromCache = false;
    let lastHistoryItem;
    if (fetchedHistory[0].length > 0) {
      // taken from fetched history
      lastHistoryItem = fetchedHistory[0][fetchedHistory[0].length - 1];
    } else {
      // taken from cache
      isLastItemTakenFromCache = stateHistory.length > 0;
      lastHistoryItem = isLastItemTakenFromCache
        ? stateHistory[stateHistory.length - 1]
        : null;
    }

    // current value of state/attribute
    let currentValue = entityConfig.attribute
      ? this.getObjectAttr(stateObj.attributes, entityConfig.attribute)
      : stateObj.state;

    // process state_map
    // null if state_map is undefined or has an empty map array
    const stateMapConfig = this._entityStateMap[index];
    const isStateMapStrictMode = stateMapConfig && stateMapConfig.keep_values !== true;
    if (isCacheConverted && isStateMapStrictMode) {
      const mock = { state: currentValue };
      this._convertState(mock, stateMapConfig);
      // get a converted currentValue (index)
      currentValue = mock.state;
    }

    // last value of state/attribute from history
    let lastHistoryValue = lastHistoryItem
      ? entityConfig.attribute && lastHistoryItem.attributes
        ? this.getObjectAttr(lastHistoryItem.attributes, entityConfig.attribute)
        : lastHistoryItem.state
      : null;
    if (lastHistoryValue && isLastItemTakenFromCache
      && isCacheConverted && isStateMapStrictMode) {
      const mock = { state: lastHistoryValue };
      this._convertState(mock, stateMapConfig);
      // get a converted last value (index)
      lastHistoryValue = mock.state;
    }

    // if the latest record from the history does not correspond to the current state/attribute
    // - add the current state/attribute to the history
    // (may happen since data in recorder may be not ready yet)
    if (lastHistoryValue !== currentValue) {
      fetchedHistory[0].push({
        entity_id: stateObj.entity_id,
        state: stateObj.state,
        last_changed: stateObj.last_changed,
        last_updated: stateObj.last_updated,
        attributes: stateObj.attributes,
      });
    }

    if (fetchedHistory[0] && fetchedHistory[0].length > 0) {
      /**
       * Seems that some old HA versions could not handle properly
       * a combination of "retrieve a history for attributes" & "skipInitialState=true".
       * As a workaround, it was implemented a hack: pass "skipInitialState=false" when
       * requesting a history for attributes, and then delete the 1st point ("initial state")
       * if skipInitialState=true.
       * In newer versions of HA (at least in 2026.8), the workaround is not required,
       * the mentioned combination is handled properly.
       * Yet the workaround stays for a compatibility with old HA versions.
       */
      if (entityConfig.attribute && skipInitialState) {
        fetchedHistory[0].shift();
      }

      // check if we should convert states to numeric values
      if (stateMapConfig || entityConfig.attribute) {
        fetchedHistory[0].forEach((item) => {
          if (entityConfig.attribute) {
            // eslint-disable-next-line no-param-reassign
            item.state = this.getObjectAttr(item.attributes, entityConfig.attribute);
            // eslint-disable-next-line no-param-reassign
            delete item.attributes;
          }
          if (stateMapConfig && isStateMapStrictMode) {
            this._convertState(item, stateMapConfig);
          }
        });
      }

      const processedPoints = fetchedHistory[0]
        .filter(item => !Number.isNaN(parseFloat(item.state)));
      const formattedPoints = processedPoints.map(item => ({
        last_changed: entityConfig.attribute ? item.last_updated : item.last_changed,
        state: item.state,
      }));
      stateHistory = [...stateHistory, ...formattedPoints];

      if (this.config.cache) {
        const data = {
          hours_to_show: this.config.hours_to_show,
          last_fetched: new Date(),
          data: stateHistory,
          version,
        };
        if (isStateMapStrictMode) {
          data.state_map_converted = true;
        }
        this
          .setCache(
            `${stateObj.entity_id}_${index}`,
            data,
            this.config.compress,
          )
          .catch((error) => {
            log(error);
            localForage.clear();
          });
      }
    }

    if (stateHistory.length === 0) return; // no history - nothing to pass to Graph

    if (this.entity[0] && stateObj.entity_id === this.entity[0].entity_id) {
      this.updateExtrema(stateHistory);
    }

    if (entityConfig.fixed_value === true) {
      const last = stateHistory[stateHistory.length - 1];
      this.Graph[index].history = [last, last];
    } else {
      this.Graph[index].history = stateHistory;
    }
  }

  async fetchRecent(entityId, start, end, skipInitialState, withAttributes) {
    let url = 'history/period';
    if (start) url += `/${start.toISOString()}`;
    url += `?filter_entity_id=${entityId}`;
    if (end) url += `&end_time=${end.toISOString()}`;
    if (skipInitialState) url += '&skip_initial_state';
    if (!withAttributes) url += '&minimal_response&no_attributes';
    if (withAttributes) url += '&significant_changes_only=0';
    return this._hass.callApi('GET', url);
  }

  updateExtrema(history) {
    const { extrema, average } = this.config.show;
    this.abs = [
      ...(extrema ? [{
        type: 'min',
        ...getMin(history, 'state'),
      }] : []),
      ...(average ? [{
        type: 'avg',
        state: getAvg(history, 'state'),
      }] : []),
      ...(extrema ? [{
        type: 'max',
        ...getMax(history, 'state'),
      }] : []),
    ];
  }

  /**
  * Convert a raw historic value using a state_map option
  * @param {object} res Record from a history
  * @param {object} stateMapConfig state_map config object
  * @returns {void}
  */
  _convertState(res, stateMapConfig) {
    const stateMapArray = stateMapConfig.map;
    const keepValues = stateMapConfig.keep_values;
    if (stateMapArray.length === 0 || keepValues === true) {
      // the "stateMapArray.length === 0" check is only needed for tests
      // comment when not debugging
      return;
    }
    const stringState = String(res.state);
    const resultIndex = stateMapArray.findIndex(s => s.value === stringState);
    if (resultIndex !== -1) {
      res.state = resultIndex;
    } else {
      res.state = NaN;
    }
  }

  /**
  * Schedule an update in "ONE_HOUR/points_per_hour" milliseconds
  * @returns {void}
  */
  setNextUpdate() {
    // if update_interval is not defined - then update dependently on "points_per_hour"
    if (!this.config.update_interval) {
      const interval = ONE_HOUR / this.config.points_per_hour;
      // clear the timer if was set earlier
      clearInterval(this.interval);
      // set new periodic action
      this.interval = setInterval(() => {
        if (!this.updating) this.updateData();
      }, interval);
    }
  }

  /**
  * Get a datetime of the interval's end
  * @returns {Date} Datetime of the interval's end
  */
  getIntervalEndDate() {
    return getIntervalEndDate(new Date(), this.config.group_by);
  }

  getCardSize() {
    return 3;
  }
}

customElements.define('mini-graph-card', MiniGraphCard);

// Configure the preview in the Lovelace card picker
window.customCards = window.customCards || [];
window.customCards.push({
  type: 'mini-graph-card',
  name: 'Mini Graph Card',
  preview: false,
  description: 'The Mini Graph card is a minimalistic and customizable graph card',
  getEntitySuggestion: (hass, entityId) => {
    if (!isNumericEntity(hass, entityId)) return null;

    return {
      config: {
        type: 'custom:mini-graph-card',
        entities: [{ entity: entityId }],
      },
    };
  },
});
