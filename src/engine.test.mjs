import test from 'node:test';
import assert from 'node:assert/strict';
import { applyScenarioAction, classifyCustomAction, scenarios } from './handler.mjs';

test('a source-level database remediation resolves the incident', () => {
  const scenario = scenarios.find((item) => item.id === 'db-connection-storm');
  const sim = { health: 58, score: 1000, metrics: scenario.metrics, actions: [], timeline: [], status: 'ACTIVE' };
  const result = applyScenarioAction(sim, scenario.actions[0]);
  assert.equal(result.resolved, true);
  assert.equal(result.sim.status, 'RESOLVED');
  assert.ok(result.sim.metrics.dbConnections < 60);
  assert.equal(result.actionRecord.verdict, 'correct');
});

test('a misleading timeout action makes the incident worse', () => {
  const scenario = scenarios.find((item) => item.id === 'db-connection-storm');
  const sim = { health: 58, score: 1000, metrics: scenario.metrics, actions: [], timeline: [], status: 'ACTIVE' };
  const result = applyScenarioAction(sim, scenario.actions[2]);
  assert.equal(result.resolved, false);
  assert.ok(result.sim.health < sim.health);
  assert.ok(result.sim.metrics.errorRate > sim.metrics.errorRate);
});

test('custom remediation maps to a known action', () => {
  const scenario = scenarios.find((item) => item.id === 'db-connection-storm');
  const action = classifyCustomAction('I would cap Lambda concurrency and then add RDS Proxy.', scenario);
  assert.equal(action.id, 'enable_pooling');
  assert.equal(action.custom, true);
});

test('incident catalog covers twelve training scenarios', () => {
  assert.equal(scenarios.length, 12);
  assert.ok(scenarios.every((scenario) => scenario.actions.length === 4));
});
