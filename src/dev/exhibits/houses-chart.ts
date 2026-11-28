import { housesFrom, inFrontOf, propOf } from './houses';

// The Chart House from the south-east: its front (the door, the tall window, the map board) and its east end, kept clear
// for the runners' board. See houses.ts.
const chart = propOf('chartHouse');
export default housesFrom('houses-chart', inFrontOf(chart, 7, chart.d / 2 + 7, 1.7), inFrontOf(chart, 1, chart.d / 2, 2.2));
