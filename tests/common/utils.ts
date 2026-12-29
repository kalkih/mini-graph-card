import type { HistoryItemType } from '../types/historyItemType';

/**
 * Sort history items by a date.
 * @param {HistoryItemType[]} arr History array to be sorted
 * @returns {HistoryItemType[]} Sorted history array
 */
export const sortHistoryByDate = (arr: HistoryItemType[]) => {
  return [...arr].sort((a, b) => {
    const timeA = a.last_changed ? new Date(a.last_changed).getTime() : 0;
    const timeB = b.last_changed ? new Date(b.last_changed).getTime() : 0;
    return timeA - timeB;
  });
};

/**
 * Add a global option.
 * @param {Record<string, any>} config Config object
 * @param {string} key Name of an option
 * @param {any} value Value of an option
 * @returns {Record<string, any>} Changed config object
 */
export const addGlobalKey = (
  config: Record<string, any>,
  key: string,
  value: any,
) => ({
  ...config,
  [key]: value,
});

/**
 * Add a per-entity option.
 * @param {Record<string, any>} config Config object
 * @param {number} index Index of an entry in config.entities
 * @param {string} key Name of an option
 * @param {any} value Value of an option
 * @returns {Record<string, any>} Changed config object
 */
export const addEntityKey = (
  config: Record<string, any>,
  index: number,
  key: string,
  value: any,
) => ({
  ...config,
  entities: config.entities.map((entity: Record<string, any>, i: number) => (
    i === index ? { ...entity, [key]: value } : entity
  )),
});
