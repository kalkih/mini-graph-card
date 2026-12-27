import test from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const TIMEZONES = ['UTC', 'America/New_York', 'Europe/Amsterdam'];
const TZ_WORKER = process.env.MGS_DATE_GROUPING_TZ_WORKER === '1';
const SELF_PATH = fileURLToPath(import.meta.url);

if (!TZ_WORKER) {
  TIMEZONES.forEach((timezone) => {
    test(`date grouping assigns values to local calendar dates (${timezone})`, () => {
      const env = {
        ...process.env,
        TZ: timezone,
        MGS_DATE_GROUPING_TZ_WORKER: '1',
      };
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync(
        process.execPath,
        ['--no-warnings', '--test', SELF_PATH],
        {
          env,
          encoding: 'utf8',
        },
      );
      assert.equal(
        result.status,
        0,
        `Tests failed in ${timezone}:\n${result.stdout}\n${result.stderr}`,
      );
    });
  });
} else {
  const dataUrl = code => `data:text/javascript,${encodeURIComponent(code)}`;

  // Load browser-oriented ES modules in Node without installing dependencies.
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@kalkih/lz-string') {
        return {
          url: dataUrl('export const compress = s => s; export const decompress = s => s;'),
          shortCircuit: true,
        };
      }
      if (specifier === 'd3-interpolate') {
        return {
          url: dataUrl('export const interpolateRgb = () => () => "#000000";'),
          shortCircuit: true,
        };
      }
      if ((specifier.startsWith('./') || specifier.startsWith('../'))
        && !path.extname(specifier)
        && context.parentURL
        && context.parentURL.startsWith('file:')) {
        const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
        if (existsSync(`${base}.js`)) {
          return { url: pathToFileURL(`${base}.js`).href, shortCircuit: true };
        }
      }
      return nextResolve(specifier, context);
    },
  });

  const { default: Graph } = await import('../src/graph.js');
  const { checkGroupBy } = await import('../src/checkOption.js');
  const { buildConfig } = await import('../src/buildConfig.js');
  const {
    getIntervalEndDate,
    getGroupBucketDates,
    getElapsedBucketDates,
    getGroupBucketIndex,
  } = await import('../src/others.js');

  const getLocalDate = (year, month, day, hours = 0, minutes = 0) => (
    new Date(year, month, day, hours, minutes, 0, 0)
  );

  const assertLocalDate = (
    date,
    year,
    month,
    day,
    hours = 0,
    minutes = 0,
  ) => {
    assert.equal(date.getFullYear(), year);
    assert.equal(date.getMonth(), month);
    assert.equal(date.getDate(), day);
    assert.equal(date.getHours(), hours);
    assert.equal(date.getMinutes(), minutes);
  };

  test('group_by date accepts non-multiple hours_to_show above the minimum', () => {
    assert.equal(checkGroupBy({ hours_to_show: 196, group_by: 'date' }), 'date');
    assert.equal(checkGroupBy({ hours_to_show: 168, group_by: 'date' }), 'date');
    assert.equal(checkGroupBy({ hours_to_show: 24, group_by: 'date' }), 'date');
    assert.equal(checkGroupBy({ hours_to_show: 23, group_by: 'date' }), 'interval');
    assert.equal(checkGroupBy({ hours_to_show: 200, group_by: 'week' }), 'week');
    assert.equal(checkGroupBy({ hours_to_show: 167, group_by: 'week' }), 'interval');
  });

  test('issue config keeps date grouping and daily points_per_hour', () => {
    const { config } = buildConfig({
      entities: [
        {
          entity: 'sensor.hvac_heating_today',
          name: 'Heat',
          show_state: true,
        },
      ],
      hours_to_show: 196,
      group_by: 'date',
      aggregate_func: 'max',
      show: {
        graph: 'bar',
        labels: true,
        legend: false,
      },
    });

    assert.equal(config.group_by, 'date');
    assert.equal(config.aggregate_func, 'max');
    assert.equal(config.points_per_hour, 1 / 24);
  });

  test('getIntervalEndDate aligns date grouping to next local midnight', () => {
    const end = getIntervalEndDate(getLocalDate(2022, 9, 23, 10), 'date');
    assertLocalDate(end, 2022, 9, 24);
  });

  test('Wednesday Oct 19 2022 value is bucketed under Oct 19, not Oct 18', () => {
    const now = getLocalDate(2022, 9, 23, 10);
    const end = getIntervalEndDate(now, 'date').getTime();
    const graph = new Graph({
      graphType: 'bar',
      hours_to_show: 196,
      points_per_hour: 1 / 24,
      groupBy: 'date',
      aggregateFuncName: 'max',
    });

    const history = [
      { state: 0.1, last_changed: getLocalDate(2022, 9, 18, 12).toISOString() },
      { state: 0.05, last_changed: getLocalDate(2022, 9, 19, 0, 5).toISOString() },
      { state: 0.59, last_changed: getLocalDate(2022, 9, 19, 12).toISOString() },
      { state: 0.2, last_changed: getLocalDate(2022, 9, 19, 23, 59).toISOString() },
      { state: 0.3, last_changed: getLocalDate(2022, 9, 20, 12).toISOString() },
    ];

    graph._endTime = end;
    const buckets = history.reduce((res, item) => graph._reducer(res, item), []);
    assert.deepEqual(
      buckets[3].map(item => item.state),
      [0.1],
    );
    assert.deepEqual(
      buckets[4].map(item => item.state),
      [0.05, 0.59, 0.2],
    );
    assert.deepEqual(
      buckets[5].map(item => item.state),
      [0.3],
    );

    graph.update(end, history);
    assert.equal(graph._coords.length, 9);
    assert.equal(graph._coords[3][2], 0.1);
    assert.equal(graph._coords[4][2], 0.59);
    assert.equal(graph._coords[5][2], 0.3);

    const bucketDates = getGroupBucketDates(
      new Date(end),
      'date',
      8 - 4,
    );
    assertLocalDate(bucketDates.start, 2022, 9, 19);
    assertLocalDate(bucketDates.end, 2022, 9, 19, 23, 59);
  });

  test('week and 12h grouping use calendar bucket boundaries', () => {
    const weekNow = getLocalDate(2022, 9, 19, 10);
    const weekEnd = getIntervalEndDate(weekNow, 'week');
    const weekGraph = new Graph({
      graphType: 'bar',
      hours_to_show: 336,
      points_per_hour: 1 / 168,
      groupBy: 'week',
      aggregateFuncName: 'max',
    });
    weekGraph._endTime = weekEnd.getTime();
    const weekHistory = [
      { state: 1, last_changed: getLocalDate(2022, 9, 10, 12).toISOString() },
      { state: 2, last_changed: getLocalDate(2022, 9, 19, 12).toISOString() },
    ];
    const weekBuckets = weekHistory.reduce(
      (res, item) => weekGraph._reducer(res, item),
      [],
    );
    assert.deepEqual(weekBuckets[0].map(item => item.state), [1]);
    assert.deepEqual(weekBuckets[1].map(item => item.state), [2]);
    const previousWeekDates = getGroupBucketDates(weekEnd, 'week', 1);
    assertLocalDate(previousWeekDates.start, 2022, 9, 10);
    assertLocalDate(previousWeekDates.end, 2022, 9, 16, 23, 59);

    const halfDayNow = getLocalDate(2022, 9, 19, 14);
    const halfDayEnd = getIntervalEndDate(halfDayNow, '12h');
    assertLocalDate(halfDayEnd, 2022, 9, 20);
    const halfDayGraph = new Graph({
      graphType: 'bar',
      hours_to_show: 24,
      points_per_hour: 1 / 12,
      groupBy: '12h',
      aggregateFuncName: 'max',
    });
    halfDayGraph._endTime = halfDayEnd.getTime();
    const halfDayHistory = [
      { state: 1, last_changed: getLocalDate(2022, 9, 19, 11).toISOString() },
      { state: 2, last_changed: getLocalDate(2022, 9, 19, 13).toISOString() },
    ];
    const halfDayBuckets = halfDayHistory.reduce(
      (res, item) => halfDayGraph._reducer(res, item),
      [],
    );
    assert.deepEqual(halfDayBuckets[0].map(item => item.state), [1]);
    assert.deepEqual(halfDayBuckets[1].map(item => item.state), [2]);
    const firstHalfDayDates = getGroupBucketDates(halfDayEnd, '12h', 1);
    assertLocalDate(firstHalfDayDates.start, 2022, 9, 19);
    assertLocalDate(firstHalfDayDates.end, 2022, 9, 19, 11, 59);
  });

  test('date bucket labels use calendar boundaries around DST transitions', () => {
    const year = 2022;
    const isNewYork = process.env.TZ === 'America/New_York';
    const isAmsterdam = process.env.TZ === 'Europe/Amsterdam';
    if (!isNewYork && !isAmsterdam) {
      return;
    }

    const now = isNewYork
      ? getLocalDate(year, 10, 9, 12)
      : getLocalDate(year, 10, 1, 12);
    const end = getIntervalEndDate(now, 'date');
    const bucketIndex = isNewYork ? 3 : 4;
    const endDay = isNewYork ? 10 : 2;
    const targetDay = isNewYork ? 6 : 30;
    const targetMonth = isNewYork ? 10 : 9;
    const endBoundary = isNewYork
      ? getLocalDate(year, 10, 10)
      : getLocalDate(year, 10, 2);

    const targetTimestamps = [
      getLocalDate(year, targetMonth, targetDay, 0, 30),
      getLocalDate(year, targetMonth, targetDay, 12),
      getLocalDate(year, targetMonth, targetDay, 23, 30),
    ];
    targetTimestamps.forEach((timestamp) => {
      assert.equal(
        getGroupBucketIndex(
          timestamp.getTime(),
          end.getTime(),
          'date',
          168,
          1 / 24,
        ),
        bucketIndex,
      );
    });

    const graph = new Graph({
      graphType: 'bar',
      hours_to_show: 168,
      points_per_hour: 1 / 24,
      groupBy: 'date',
      aggregateFuncName: 'max',
    });
    const history = targetTimestamps.map(
      (timestamp, index) => ({
        state: index + 1,
        last_changed: timestamp.toISOString(),
      }),
    );
    graph._endTime = end.getTime();
    const buckets = history.reduce((res, item) => graph._reducer(res, item), []);
    assert.equal(buckets[bucketIndex].length, 3);
    assert.equal(end.getDate(), endDay);

    const bucketDates = getGroupBucketDates(endBoundary, 'date', 6 - bucketIndex);
    assertLocalDate(bucketDates.start, year, targetMonth, targetDay);
    assertLocalDate(bucketDates.end, year, targetMonth, targetDay, 23, 59);

    const longDayNow = isNewYork
      ? getLocalDate(year, 10, 6, 12)
      : getLocalDate(year, 9, 30, 12);
    const longDayEnd = getIntervalEndDate(longDayNow, 'date');
    assertLocalDate(longDayEnd, year, targetMonth, targetDay + 1);
    const longDayGraph = new Graph({
      graphType: 'bar',
      hours_to_show: 24,
      points_per_hour: 1 / 24,
      groupBy: 'date',
      aggregateFuncName: 'max',
    });
    longDayGraph._endTime = longDayEnd.getTime();
    const longDayHistory = [
      { state: 10, last_changed: getLocalDate(year, targetMonth, targetDay, 0, 5).toISOString() },
      { state: 5, last_changed: getLocalDate(year, targetMonth, targetDay, 0, 30).toISOString() },
      { state: 2, last_changed: getLocalDate(year, targetMonth, targetDay, 12).toISOString() },
    ];
    const longDayBuckets = longDayHistory.reduce(
      (res, item) => longDayGraph._reducer(res, item),
      [],
    );
    assert.deepEqual(longDayBuckets[0].map(item => item.state), [10, 5, 2]);
  });

  test('elapsed interval bucket labels have distinct start and end dates', () => {
    const endBoundary = getLocalDate(2022, 9, 23, 12);
    const interval = 3600000;
    const oneMinute = 60000;
    const dates = getElapsedBucketDates(endBoundary, interval, 2, oneMinute);
    assert.notEqual(dates.start.getTime(), dates.end.getTime());
    assert.equal(
      dates.end.getTime(),
      endBoundary.getTime() - oneMinute - (interval * 2),
    );
    assert.equal(
      dates.start.getTime(),
      endBoundary.getTime() - (interval * 3),
    );
  });

  test('non-calendar interval grouping keeps its existing bucket boundaries', () => {
    const endTime = Date.parse('2026-01-01T12:00:00.000Z');
    const graph = new Graph({
      graphType: 'line',
      hours_to_show: 4,
      points_per_hour: 2,
    });
    graph._endTime = endTime;

    const history = [
      { state: 123, last_changed: new Date(endTime - 4.5 * 3600000).toISOString() },
      { state: 888, last_changed: new Date(endTime - 4 * 3600000).toISOString() },
      { state: 777, last_changed: new Date(endTime - 3.5 * 3600000).toISOString() },
      { state: 111, last_changed: new Date(endTime - 1).toISOString() },
    ];
    const buckets = history.reduce((res, item) => graph._reducer(res, item), []);
    assert.deepEqual(buckets[0].map(item => item.state), [888]);
    assert.deepEqual(buckets[1].map(item => item.state), [777]);
    assert.deepEqual(buckets[7].map(item => item.state), [111]);
  });
}
