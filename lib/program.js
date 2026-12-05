(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StrongerProgram = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const workouts = {
    A: {
      code: 'A', name: 'Lower body + chest', subtitle: 'Squat, hinge, push, pull, and core', duration: '40–45 min', focus: 'Glutes · legs · chest · back · core',
      exercises: [
        { id: 'goblet-squat', name: 'Goblet squat', sets: 3, reps: '8–12', target: 10, muscle: 'Glutes & legs', tags: ['glutes'], instructions: 'Hold one dumbbell at chest height. Stand about shoulder-width apart. Sit hips down and back, keeping your chest lifted and knees tracking with your toes. Stand by pressing through the whole foot.' },
        { id: 'romanian-deadlift', name: 'Dumbbell Romanian deadlift', sets: 3, reps: '8–12', target: 10, muscle: 'Glutes & hamstrings', tags: ['glutes'], instructions: 'Hold a dumbbell in each hand. Keep a soft bend in your knees and push your hips backward. Lower the weights close to your legs until you feel a hamstring stretch; keep your spine neutral, then stand by driving your hips forward.' },
        { id: 'floor-chest-press', name: 'Dumbbell floor chest press', sets: 3, reps: '8–12', target: 10, muscle: 'Chest & triceps', tags: ['upper'], instructions: 'Lie on your back with knees bent and weights above your chest. Lower elbows until upper arms gently touch the floor. Keep elbows slightly tucked, then press up without bouncing.' },
        { id: 'single-arm-row', name: 'Single-arm dumbbell row', sets: 3, reps: '10 each side', target: 10, muscle: 'Back & biceps', tags: ['upper'], instructions: 'Support one hand on a sturdy bench or chair and hinge forward. Let the dumbbell hang, then draw your elbow toward your hip. Keep shoulders and hips square; avoid rotating your torso.' },
        { id: 'calf-raise', name: 'Standing dumbbell calf raise', sets: 2, reps: '12–15', target: 15, muscle: 'Calves & ankles', tags: ['legs'], instructions: 'Hold weights at your sides and use a wall for balance if helpful. Rise onto the balls of your feet, pause, then lower your heels slowly through a comfortable range.' },
        { id: 'dead-bug', name: 'Dead bug', sets: 2, reps: '10 each side', target: 10, muscle: 'Deep core', tags: ['core'], instructions: 'Lie on your back with arms up and knees over hips. Gently brace your abdomen. Extend the opposite arm and leg without letting your lower back arch, return, and alternate.' }
      ]
    },
    B: {
      code: 'B', name: 'Glutes + shoulders + back', subtitle: 'Single-leg strength and upper-body stability', duration: '40–45 min', focus: 'Glutes · hips · shoulders · back · core',
      exercises: [
        { id: 'reverse-lunge', name: 'Dumbbell reverse lunge', sets: 3, reps: '8–10 each leg', target: 8, muscle: 'Glutes & quads', tags: ['glutes'], instructions: 'Hold dumbbells at your sides. Step one foot backward and bend both knees as far as comfortable while keeping the front knee aligned with the foot. Push through the front foot to return. Use a shorter range or bodyweight if balance is limiting.' },
        { id: 'hip-thrust', name: 'Dumbbell hip thrust', sets: 3, reps: '10–12', target: 10, muscle: 'Glutes', tags: ['glutes'], instructions: 'Rest your upper back against a stable bench or couch, with a padded dumbbell across your hips. Drive through your feet and lift hips until torso and thighs align. Pause and squeeze glutes; avoid over-arching your lower back. Floor glute bridges are a good alternative.' },
        { id: 'shoulder-press', name: 'Dumbbell shoulder press', sets: 3, reps: '8–10', target: 8, muscle: 'Shoulders & triceps', tags: ['upper'], instructions: 'Start with dumbbells at shoulder height. Brace your abdomen and press overhead without flaring your ribs. Lower slowly. Seated or standing is fine.' },
        { id: 'chest-supported-row', name: 'Chest-supported dumbbell row', sets: 3, reps: '10–12', target: 10, muscle: 'Upper back', tags: ['upper'], instructions: 'Lie chest-down on an incline bench with weights hanging below shoulders. Pull elbows back and gently squeeze shoulder blades; lower with control. A supported one-arm row is an alternative if you do not have an incline bench.' },
        { id: 'lateral-raise', name: 'Dumbbell lateral raise', sets: 2, reps: '12–15', target: 12, muscle: 'Shoulders', tags: ['upper'], instructions: 'Use light weights. Raise arms out to the sides to about shoulder height with a soft elbow bend. Keep shoulders relaxed and avoid swinging; lower slowly.' },
        { id: 'side-plank', name: 'Side plank', sets: 2, reps: '20–40 sec each side', target: 25, unit: 'seconds', muscle: 'Obliques & lateral core', tags: ['core'], instructions: 'Support yourself on one forearm, with legs straight or knees bent. Lift hips so your body forms a straight line. Keep shoulders stacked and breathe steadily.' }
      ]
    },
    C: {
      code: 'C', name: 'Full body + accessories', subtitle: 'Single-leg control, chest, back, and arms', duration: '35–45 min', focus: 'Glutes · balance · chest · back · arms',
      exercises: [
        { id: 'step-up', name: 'Dumbbell step-up', sets: 2, reps: '8–10 each leg', target: 8, muscle: 'Glutes & quads', tags: ['glutes'], instructions: 'Use a low, stable step or platform. Place the whole foot on it and drive through that leg to stand. Lower slowly. Avoid bouncing off the trailing foot or using a step that makes your pelvis tilt.' },
        { id: 'single-leg-rdl', name: 'Single-leg Romanian deadlift', sets: 2, reps: '8–10 each leg', target: 8, muscle: 'Glutes & hamstrings', tags: ['glutes'], instructions: 'Hold one or two light dumbbells. Balance on one leg with a soft knee, hinge at the hip and extend the other leg behind you. Keep hips level and spine neutral. Use fingertips on a wall for balance if needed.' },
        { id: 'incline-push-up', name: 'Incline push-up', sets: 3, reps: '8–12', target: 8, muscle: 'Chest, shoulders & triceps', tags: ['upper'], instructions: 'Place hands on a stable counter or bench. Keep your body in a straight line, lower your chest toward the support, then push away. A higher surface makes it easier.' },
        { id: 'bent-over-row', name: 'Bent-over dumbbell row', sets: 3, reps: '10–12', target: 10, muscle: 'Back & biceps', tags: ['upper'], instructions: 'Hinge at your hips with a neutral spine. Pull dumbbells toward your waist, keeping elbows close to your sides. Lower slowly without using momentum.' },
        { id: 'bicep-curl', name: 'Dumbbell bicep curl', sets: 2, reps: '10–12', target: 10, muscle: 'Biceps', tags: ['arms'], instructions: 'Keep elbows near your ribs and wrists neutral. Curl weights toward shoulders without swinging, then lower slowly.' },
        { id: 'overhead-triceps-extension', name: 'Overhead triceps extension', sets: 2, reps: '10–12', target: 10, muscle: 'Triceps', tags: ['arms'], instructions: 'Hold one dumbbell with both hands overhead. Bend elbows to lower the weight behind your head, then straighten arms. Keep ribs down and use a comfortable range.' }
      ]
    }
  };

  const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  function setsForWeek(exercise, week) {
    if (week <= 2 || week === 8 || week === 12) return 2;
    if (week >= 3 && week <= 4) return 2;
    return exercise.sets;
  }
  function getProgramWeek(startDate, today) {
    const start = Date.parse(`${startDate}T00:00:00Z`);
    const current = Date.parse(`${today}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(current)) return 1;
    return Math.max(1, Math.floor((current - start) / 604800000) + 1);
  }
  function getWeekPlan(week) {
    const strength = code => ({ type: 'strength', code, title: `Workout ${code}`, detail: workouts[code].name });
    const run = (kind, title, detail) => ({ type: 'activity', activityType: kind, title, detail });
    const pilates = (detail = '25–35 minutes · core, hips, control') => run('pilates', 'Pilates', detail);
    const yoga = (detail = '15–25 minutes · gentle mobility') => run('yoga', 'Yoga / mobility', detail);
    const rest = (title = 'Rest / recovery', detail = 'Take a full rest day or enjoy an easy walk') => run('recovery', title, detail);
    let days;
    if (week <= 2) {
      days = [strength('A'), run('run_easy', 'Easy run', '20–25 minutes · conversational pace'), pilates('25–35 minutes · core, hips, control'), rest('Rest or easy walk'), strength('B'), run('run_long', 'Long easy run', '25–30 minutes · relaxed pace'), rest('Rest')];
    } else if (week >= 3 && week <= 7) {
      days = [strength('A'), run('run_easy', 'Easy run', '22–30 minutes · conversational pace'), strength('B'), pilates(), strength('C'), run('run_long', 'Long easy run', week <= 4 ? '30–35 minutes · relaxed pace' : '30–40 minutes · relaxed pace'), rest('Recovery')];
    } else if (week === 8) {
      days = [strength('A'), run('run_easy', 'Easy run', '20–25 minutes · relaxed pace'), rest('Recovery / gentle mobility'), rest('Rest'), strength('B'), run('run_long', 'Long easy run', '25–30 minutes · relaxed pace'), rest('Rest')];
    } else if (week >= 9 && week <= 11) {
      days = [strength('A'), run('run_easy', 'Easy run', '25–30 minutes · conversational pace'), strength('B'), pilates(week === 9 || week === 11 ? '25–35 minutes · optional 15–20-minute easy run instead' : '25–35 minutes · core, hips, control'), strength('C'), run('run_long', 'Long easy run', week === 11 ? '40–45 minutes · relaxed pace' : '35–40 minutes · relaxed pace'), rest('Recovery')];
    } else if (week === 12) {
      days = [strength('A'), run('run_easy', 'Easy run', '20–25 minutes · relaxed pace'), rest('Recovery / gentle mobility'), rest('Rest'), strength('B'), run('run_long', 'Easy run', '25–30 minutes · comfortable pace'), rest('Rest')];
    } else {
      days = [strength('A'), run('run_easy', 'Easy run', '25–35 minutes · conversational pace'), strength('B'), pilates(), strength('C'), run('run_long', 'Long easy run', '35–50 minutes · relaxed pace'), rest('Recovery')];
    }
    return days.map((item, i) => ({ ...item, dayIndex: i, day: weekdays[i] }));
  }
  function phaseForWeek(week) {
    if (week <= 2) return { name: 'Build the habit', description: 'Two strength days, two easy runs, and one Pilates session. Learn your working weights and leave 3–4 reps in reserve.' };
    if (week <= 4) return { name: 'Introduce three strength days', description: 'Add Workout C and establish the weekly rhythm. Keep weights controlled and leave 2–3 reps in reserve.' };
    if (week <= 7) return { name: 'Build strength and muscle', description: 'Use the full planned sets on compound movements. Progress repetitions first, then load; leave around 1–2 reps in reserve.' };
    if (week === 8) return { name: 'Recovery week', description: 'Reduce volume and use lighter weights. Let your body absorb the previous training block.' };
    if (week <= 11) return { name: 'Develop and consolidate', description: 'Return to the full strength routine. Optional short easy running can be added only when recovery is good.' };
    if (week === 12) return { name: 'Review and reset', description: 'Reduce volume, review your logs, and compare your progress with week one.' };
    return { name: 'Long-term maintenance', description: 'Continue three balanced strength sessions, two easy runs, and regular mobility. Adjust volume to your life and recovery.' };
  }
  return { workouts, weekdays, setsForWeek, getProgramWeek, getWeekPlan, phaseForWeek };
});
