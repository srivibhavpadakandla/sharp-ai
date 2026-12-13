/**
 * Documentation vocabulary for questions asked in a student's words.
 *
 * Each rule covers a question that failed on the live site because the page
 * that answers it uses none of the question's words. The manual's scoring table
 * is headed "Point Values", not "points in autonomous this season". Keep this
 * short: a rule is added for an observed miss and checked by ingest/src/eval.js.
 */
const RULES = [
  [/\b(how many|what|which) points?\b|\bpoints? (is|are|for|do|does)\b|\bworth\b.*\bpoints?\b/i, 'point values match points table'],
  [/\b(imu|gyro)\b.*\b(heading|yaw|angle|read)\b|\b(heading|yaw|angle)\b.*\b(imu|gyro)\b/i, 'read IMU angles basic getRobotYawPitchRollAngles getYaw'],
  [/\blimelight\b/i, 'SensorLimelight3A getLatestResult'],
  [/\b(los(e|es|ing)|no) power\b|\bbrown(s|ed|ing)?[- ]?outs?\b|\bshuts? (off|down)\b/i, 'battery voltage current draw wiring'],
  [/\b(at the same time|simultaneously|at once)\b/i, 'parallel ParallelAction'],
  [/\b(can|may) (i|we) (use|have|put)\b.*\b(robot|match|competition)\b/i, 'legal allowed ROBOT construction rules materials'],
];

export function expansionFor(question) {
  return RULES.filter(([pattern]) => pattern.test(question)).map(([, terms]) => terms).join(' ');
}
