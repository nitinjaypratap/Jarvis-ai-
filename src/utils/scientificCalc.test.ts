import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateScientificExpression } from './scientificCalc';

test('evaluateScientificExpression computes basic ops, parentheses, sqrt, percentages, and powers', () => {
  assert.equal(evaluateScientificExpression('2 + 3 * 4'), '14');
  assert.equal(evaluateScientificExpression('(2 + 3) * 4'), '20');
  assert.equal(evaluateScientificExpression('√(81) + 5'), '14');
  assert.equal(evaluateScientificExpression('√16'), '4');
  assert.equal(evaluateScientificExpression('50%'), '0.5');
  assert.equal(evaluateScientificExpression('200%10'), '20');
  assert.equal(evaluateScientificExpression('2^5'), '32');
  assert.equal(evaluateScientificExpression('10 ÷ 4'), '2.5');
});

test('evaluateScientificExpression rejects invalid expressions and division by zero', () => {
  assert.throws(() => evaluateScientificExpression('5/0'));
  assert.throws(() => evaluateScientificExpression('sqrt(-4)'));
  assert.throws(() => evaluateScientificExpression('(2+3'));
  assert.throws(() => evaluateScientificExpression('alert(1)'));
});
