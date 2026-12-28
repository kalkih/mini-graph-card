import type { stateObjType } from '../types/stateObjType';

const STATE_OBJ_COMMON = {
  last_changed: '2026-11-01T12:00:00.000Z',
  last_updated: '2026-11-01T12:01:00.000Z',
  attributes: {
    abc: 456,
    status: 'on',
  },
};

export const STATE_OBJ_NUMERIC: stateObjType = {
  entity_id: 'sensor.xxx',
  state: '55',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: STATE_OBJ_COMMON.attributes,
};

export const STATE_OBJ_STRING: stateObjType = {
  entity_id: 'sensor.yyy',
  state: 'on',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: STATE_OBJ_COMMON.attributes,
};

////////////////////////////////////////////////////////////

export const STATE_OBJ_numeric_1: stateObjType = {
  entity_id: 'sensor.numeric_1',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    unit_of_measurement: 'x',
  },
};

export const STATE_OBJ_numeric_2: stateObjType = {
  entity_id: 'sensor.numeric_2',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    state_class: 'measurement',
  },
};

export const STATE_OBJ_numeric_3: stateObjType = {
  entity_id: 'sensor.numeric_3',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    unit_of_measurement: 'x',
    state_class: 'measurement',
  },
};

export const STATE_OBJ_numeric_unitless: stateObjType = {
  entity_id: 'sensor.numeric_unitless',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    state_class: 'measurement',
  },
};

export const STATE_OBJ_numeric_reversed_order: stateObjType = {
  entity_id: 'sensor.numeric_reversed_order',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    unit_of_measurement: '$',
    unit_first: true,
    literal_empty: true,
  },
};

export const STATE_OBJ_empty_uom: stateObjType = {
  entity_id: 'sensor.empty_uom',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: { unit_of_measurement: '' },
};

export const STATE_OBJ_null_state_class: stateObjType = {
  entity_id: 'sensor.null_state_class',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: { state_class: null },
};

export const STATE_OBJ_attribute: stateObjType = {
  entity_id: 'sensor.attribute',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: { attr: 456 },
};

export const STATE_OBJ_attribute_with_uom: stateObjType = {
  entity_id: 'sensor.attribute_with_uom',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    unit_of_measurement: 'x',
    attr: 456,
    attr_unit: 'uom',
  },
};

export const STATE_OBJ_attribute_with_empty_uom: stateObjType = {
  entity_id: 'sensor.attribute_with_empty_uom',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    unit_of_measurement: 'x',
    attr: 456,
    attr_unit: '',
  },
};

export const STATE_OBJ_attribute_object: stateObjType = {
  entity_id: 'sensor.attribute_object',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    unit_of_measurement: 'x',
    attr_obj: { attr: 456 },
  },
};

export const STATE_OBJ_numeric_unitless_attribute_object: stateObjType = {
  entity_id: 'sensor.numeric_unitless_attribute_object',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    state_class: 'measurement',
    attr_obj: { attr: 456 },
    attr: 456,
  },
};

export const STATE_OBJ_attribute_with_uom_object_attr: stateObjType = {
  entity_id: 'sensor.attribute_with_uom_object_attr',
  state: '123',
  last_changed: STATE_OBJ_COMMON.last_changed,
  last_updated: STATE_OBJ_COMMON.last_updated,
  attributes: {
    unit_of_measurement: 'x',
    attr: 456,
    attr_unit: 'uom',
    attr_obj: { attr: 456 },
  },
};
