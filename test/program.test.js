const test = require('node:test');
const assert = require('node:assert/strict');
const Program = require('../lib/program');

test('strength templates include A, B, and C', () => {
  assert.deepEqual(Object.keys(Program.workouts), ['A', 'B', 'C']);
  assert.equal(Program.workouts.A.exercises.length, 6);
  assert.equal(Program.workouts.B.exercises.length, 6);
  assert.equal(Program.workouts.C.exercises.length, 6);
});

test('progression phases reduce sets in introductory and deload weeks', () => {
  const squat = Program.workouts.A.exercises[0];
  assert.equal(Program.setsForWeek(squat, 1), 2);
  assert.equal(Program.setsForWeek(squat, 4), 2);
  assert.equal(Program.setsForWeek(squat, 5), 3);
  assert.equal(Program.setsForWeek(squat, 8), 2);
  assert.equal(Program.setsForWeek(squat, 10), 3);
  assert.equal(Program.setsForWeek(squat, 12), 2);
});

test('week plan begins with two strength sessions and adds Workout C in week 3', () => {
  const week1 = Program.getWeekPlan(1);
  const week3 = Program.getWeekPlan(3);
  assert.deepEqual(week1.filter(day => day.type === 'strength').map(day => day.code), ['A', 'B']);
  assert.deepEqual(week3.filter(day => day.type === 'strength').map(day => day.code), ['A', 'B', 'C']);
});

test('week 8 is a deload schedule and week 12 is a review schedule', () => {
  assert.deepEqual(Program.getWeekPlan(8).filter(day => day.type === 'strength').map(day => day.code), ['A', 'B']);
  assert.deepEqual(Program.getWeekPlan(12).filter(day => day.type === 'strength').map(day => day.code), ['A', 'B']);
  assert.equal(Program.phaseForWeek(8).name, 'Recovery week');
});

test('program week calculation handles dates', () => {
  assert.equal(Program.getProgramWeek('2026-01-05', '2026-01-05'), 1);
  assert.equal(Program.getProgramWeek('2026-01-05', '2026-01-11'), 1);
  assert.equal(Program.getProgramWeek('2026-01-05', '2026-01-12'), 2);
});


test('maintenance weeks return the sustainable three-day strength rhythm', () => {
  const maintenance = Program.getWeekPlan(16);
  assert.deepEqual(maintenance.filter(day => day.type === 'strength').map(day => day.code), ['A', 'B', 'C']);
  assert.equal(Program.phaseForWeek(16).name, 'Long-term maintenance');
});

test('glute and core target exercises are included in the templates', () => {
  const all = Object.values(Program.workouts).flatMap(workout => workout.exercises);
  assert.ok(all.some(exercise => exercise.id === 'hip-thrust' && exercise.tags.includes('glutes')));
  assert.ok(all.some(exercise => exercise.id === 'dead-bug' && exercise.tags.includes('core')));
  assert.ok(all.some(exercise => exercise.id === 'side-plank' && exercise.unit === 'seconds'));
});
