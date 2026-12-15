import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateSwipeDirectionLock,
  resolveKeyboardModeTransition,
  resolveSwipeModeTransition,
  resolveWheelModeTransition,
  shouldIgnoreGestureTarget,
} from './swipeNavigation.ts';

test('evaluateSwipeDirectionLock cancels vertical scrolling and locks clean horizontal swipes', () => {
  assert.equal(evaluateSwipeDirectionLock(6, 14), 'vertical');
  assert.equal(evaluateSwipeDirectionLock(12, 12), 'vertical');
  assert.equal(evaluateSwipeDirectionLock(24, 6), 'horizontal');
  assert.equal(evaluateSwipeDirectionLock(-30, 8), 'horizontal');
  assert.equal(evaluateSwipeDirectionLock(10, 5), 'undecided');
});

test('resolveSwipeModeTransition opens AI Arena on swipe-right from Home and returns on swipe-left from Arena', () => {
  // Home -> swipe right -> Arena
  assert.equal(resolveSwipeModeTransition('home', 90, 260), 'arena');
  // Home -> flick right -> Arena
  assert.equal(resolveSwipeModeTransition('home', 50, 80), 'arena');
  // Home -> swipe left or short drag -> stays null
  assert.equal(resolveSwipeModeTransition('home', -95, 250), null);
  assert.equal(resolveSwipeModeTransition('home', 35, 300), null);

  // Arena -> swipe left -> Home
  assert.equal(resolveSwipeModeTransition('arena', -90, 260), 'home');
  // Arena -> flick left -> Home
  assert.equal(resolveSwipeModeTransition('arena', -48, 80), 'home');
  // Arena -> swipe right or short drag -> stays null
  assert.equal(resolveSwipeModeTransition('arena', 95, 250), null);
  assert.equal(resolveSwipeModeTransition('arena', -30, 300), null);
});

test('resolveWheelModeTransition handles trackpad horizontal gestures and ignores vertical wheel scroll', () => {
  // Vertical scroll ignored and resets accumulation
  const vertical = resolveWheelModeTransition('home', 10, 50, 40);
  assert.equal(vertical.nextMode, null);
  assert.equal(vertical.nextAccumulatedX, 0);

  // Accumulated horizontal trackpad gesture
  const step1 = resolveWheelModeTransition('home', 50, 2, 0);
  assert.equal(step1.nextMode, null);
  assert.equal(step1.nextAccumulatedX, 50);

  const step2 = resolveWheelModeTransition('home', 45, 2, step1.nextAccumulatedX);
  assert.equal(step2.nextMode, 'arena');
  assert.equal(step2.nextAccumulatedX, 0);

  // Back to Home from Arena
  const back = resolveWheelModeTransition('arena', -95, 5, 0);
  assert.equal(back.nextMode, 'home');
});

test('resolveKeyboardModeTransition handles Alt+Arrows, Escape, and respects editable inputs & overlays', () => {
  assert.equal(resolveKeyboardModeTransition('home', 'ArrowRight', true, true, false), 'arena');
  assert.equal(resolveKeyboardModeTransition('arena', 'ArrowLeft', true, true, false), 'home');
  assert.equal(resolveKeyboardModeTransition('arena', 'Escape', false, false, false), 'home');
  assert.equal(resolveKeyboardModeTransition('home', 'ArrowRight', false, true, false), null);
  assert.equal(resolveKeyboardModeTransition('home', 'ArrowRight', false, false, true), null);
});

test('shouldIgnoreGestureTarget blocks swipes starting inside inputs, buttons, sliders, and horizontal scrollers', () => {
  assert.equal(shouldIgnoreGestureTarget({ tagName: 'INPUT' }), true);
  assert.equal(shouldIgnoreGestureTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(shouldIgnoreGestureTarget({ tagName: 'BUTTON' }), true);
  assert.equal(shouldIgnoreGestureTarget({ tagName: 'DIV', role: 'slider' }), true);
  assert.equal(shouldIgnoreGestureTarget({ tagName: 'DIV', insideHorizontalScroll: true }), true);
  assert.equal(shouldIgnoreGestureTarget({ tagName: 'DIV', noSwipe: true }), true);
  assert.equal(shouldIgnoreGestureTarget({ tagName: 'SECTION' }), false);
});
