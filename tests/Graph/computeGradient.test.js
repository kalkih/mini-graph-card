import assert from 'assert';
import Graph from '../../src/graph';

const thresholds = [
  { value: 150, color: 'red' },
  { value: 100, color: 'white' },
  { value: 0, color: 'black' },
  { value: -50, color: 'blue' },
];

// Only the black-to-white segment crosses the visible range.
const graph = new Graph({ height: 100, margin: [5, 5] });
graph.min = 25;
graph.max = 75;
assert.deepStrictEqual(graph.computeGradient(thresholds), [
  { offset: 10, color: 'rgb(191, 191, 191)' },
  { offset: 90, color: 'rgb(64, 64, 64)' },
]);

// If the entire range is below the thresholds, keep the nearest color.
graph.min = -100;
graph.max = -75;
assert.deepStrictEqual(graph.computeGradient(thresholds), [{ offset: 10, color: 'blue' }]);
