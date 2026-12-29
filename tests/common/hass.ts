import { vi } from 'vitest';
import {
  STATE_OBJ_numeric_1,
  STATE_OBJ_numeric_2,
  STATE_OBJ_numeric_3,
  STATE_OBJ_numeric_unitless,
  STATE_OBJ_numeric_reversed_order,
  STATE_OBJ_empty_uom,
  STATE_OBJ_null_state_class,
  STATE_OBJ_attribute,
  STATE_OBJ_attribute_with_uom,
  STATE_OBJ_attribute_with_empty_uom,
  STATE_OBJ_attribute_object,
  STATE_OBJ_numeric_unitless_attribute_object,
  STATE_OBJ_attribute_with_uom_object_attr,
} from './stateObj';

type EntityFormatPartType = {
  type: 'value' | 'unit' | 'literal';
  value: string;
};

export const formatEntityStateToPartsMock = (
  stateObj: any,
  state?: string | number,
): EntityFormatPartType[] => {
  const val = state !== undefined
    ? state
    : stateObj?.state;
  const valuePart: EntityFormatPartType = { type: 'value', value: String(val) };
  const unit = stateObj?.attributes?.unit_of_measurement;

  if (!unit) {
    return [valuePart];
  }

  const literalPart: EntityFormatPartType = stateObj?.attributes?.literal_empty
    ? { type: 'literal', value: '' }
    : { type: 'literal', value: ' ' };
  const unitPart: EntityFormatPartType = { type: 'unit', value: String(unit) };

  if (stateObj?.attributes?.unit_first) {
    return [unitPart, literalPart, valuePart];
  }

  return [valuePart, literalPart, unitPart];
};

export const formatEntityAttributeValueToPartsMock = (
  stateObj: any,
  attribute: string,
  state?: string | number,
): EntityFormatPartType[] => {
  const val = state !== undefined
    ? state
    : stateObj?.attributes?.[attribute];
  const valuePart: EntityFormatPartType = { type: 'value', value: String(val) };
  const unit = stateObj?.attributes?.[`${attribute}_unit`]; // imitate attr's unit

  if (!unit) {
    return [valuePart];
  }

  const literalPart: EntityFormatPartType = { type: 'literal', value: ' ' };
  const unitPart: EntityFormatPartType = { type: 'unit', value: String(unit) };

  if (stateObj?.attributes?.[`${attribute}_unit_first`] || stateObj?.attributes?.unit_first) {
    return [unitPart, literalPart, valuePart];
  }

  return [valuePart, literalPart, unitPart];
};

////////////////////////////////////////////////////////////////////////////

export const attachFormatFuncs = <T extends Record<string, any>>(targetHass: T) => ({
  ...targetHass,
  locale: targetHass.locale ?? { language: 'en' },
  formatEntityStateToParts: vi.fn(formatEntityStateToPartsMock),
  formatEntityAttributeValueToParts: vi.fn(formatEntityAttributeValueToPartsMock),
});

////////////////////////////////////////////////////////////////////////////

export const hass = {
  states: {
    'sun.sun': {
      entity_id: 'sun.sun',
      attributes: {},
    },
    'automation.test': {
      entity_id: 'automation.test',
      attributes: {},
    },
    'sensor.non_numeric': {
      entity_id: 'sensor.non_numeric',
      attributes: {},
    },
    'sensor.numeric_1': STATE_OBJ_numeric_1,
    'sensor.numeric_2': STATE_OBJ_numeric_2,
    'sensor.numeric_3': STATE_OBJ_numeric_3,
    'sensor.numeric_unitless': STATE_OBJ_numeric_unitless,
    'sensor.numeric_reversed_order': STATE_OBJ_numeric_reversed_order,
    'sensor.empty_uom': STATE_OBJ_empty_uom,
    'sensor.null_state_class': STATE_OBJ_null_state_class,
    'sensor.attribute': STATE_OBJ_attribute,
    'sensor.attribute_with_uom': STATE_OBJ_attribute_with_uom,
    'sensor.attribute_with_empty_uom': STATE_OBJ_attribute_with_empty_uom,
    'sensor.attribute_object': STATE_OBJ_attribute_object,
    'sensor.numeric_unitless_attribute_object': STATE_OBJ_numeric_unitless_attribute_object,
    'sensor.attribute_with_uom_object_attr': STATE_OBJ_attribute_with_uom_object_attr,
  },
};
